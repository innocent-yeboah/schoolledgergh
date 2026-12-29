import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

const preamble = `
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant anon to current_user;
grant authenticated to current_user;
grant service_role to current_user;
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
`;

describe("school ledger RLS", () => {
  it("isolates schools, derives balances, and blocks anon and forged sent logs", async () => {
    const db = new PGlite();
    const migrationDir = new URL("../supabase/migrations/", import.meta.url);
    const migrations = readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort();
    await db.exec(preamble);
    for (const name of migrations) {
      await db.exec(readFileSync(new URL(name, migrationDir), "utf8"));
    }

    const paid = await db.query<{ count: string }>(
      "select count(*)::text as count from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name = 'paid'",
    );
    expect(paid.rows[0].count).toBe("0");
    const secret = await db.query<{ count: string }>(
      "select count(*)::text as count from information_schema.columns where table_schema = 'public' and table_name = 'schools' and (column_name ilike '%key%' or column_name = 'sms_config')",
    );
    expect(secret.rows[0].count).toBe("0");

    const policies = await db.query<{ roles: string }>("select roles::text as roles from pg_policies where schemaname = 'public'");
    expect(policies.rows.length).toBeGreaterThan(0);
    for (const policy of policies.rows) {
      expect(policy.roles).not.toContain("anon");
      expect(policy.roles).not.toBe("{public}");
    }

    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data) values
        ('${USER_A}', 'a@school.test', '{"full_name":"Ama"}'),
        ('${USER_B}', 'b@school.test', '{"full_name":"Kojo"}');
    `);

    const schoolA = await asUser(db, USER_A, async () => {
      const inserted = await db.query<{ id: string }>(
        `insert into public.schools (user_id, name, term, academic_year)
         values ('${USER_A}', 'Ama School', 'Term 1', '2026/2027') returning id`,
      );
      const schoolId = inserted.rows[0].id;
      await db.exec(`
        insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
        values ('S1', '${schoolId}', '${USER_A}', 'Kojo', 'Mensah', 'Basic 4', 'Akua', '0244000000', 400);
        insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
        values ('P1', '${schoolId}', '${USER_A}', 'S1', 'Kojo Mensah', 'Basic 4', 150, 'Cash', '2026-10-01', 'SL-1');
      `);
      return schoolId;
    });

    await asUser(db, USER_A, async () => {
      const status = await db.query<{ amount_paid: string; balance: string; fee_status: string }>(
        "select amount_paid::text, balance::text, fee_status from public.student_fee_status where id = 'S1'",
      );
      expect(status.rows[0]).toEqual({ amount_paid: "150.00", balance: "250.00", fee_status: "partial" });
      await db.exec(`
        insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
        values ('P2', '${schoolA}', '${USER_A}', 'S1', 'Kojo Mensah', 'Basic 4', 250, 'Cash', '2026-10-02', 'SL-2');
      `);
      const settled = await db.query<{ balance: string; fee_status: string }>(
        "select balance::text, fee_status from public.student_fee_status where id = 'S1'",
      );
      expect(settled.rows[0]).toEqual({ balance: "0.00", fee_status: "paid" });
      await expect(
        db.exec(`
          insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
          values ('P3', '${schoolA}', '${USER_A}', 'S1', 'Kojo Mensah', 'Basic 4', 1, 'Cash', '2026-10-03', 'SL-3');
        `),
      ).rejects.toThrow(/outstanding balance/);
      await db.exec(`
        insert into public.message_log (school_id, user_id, channel, message_type, recipient, status)
        values ('${schoolA}', '${USER_A}', 'whatsapp', 'reminder', 'Akua', 'opened');
      `);
      await expect(
        db.exec(`
          insert into public.message_log (school_id, user_id, channel, message_type, recipient, status)
          values ('${schoolA}', '${USER_A}', 'sms', 'sms', 'Akua', 'sent');
        `),
      ).rejects.toThrow(/marked sent only by the server/);
    });

    await asUser(db, USER_B, async () => {
      const schools = await db.query("select id from public.schools");
      const students = await db.query("select id from public.students");
      const payments = await db.query("select id from public.payments");
      expect(schools.rows).toEqual([]);
      expect(students.rows).toEqual([]);
      expect(payments.rows).toEqual([]);
      await expect(
        db.exec(`
          insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
          values ('S2', '${schoolA}', '${USER_B}', 'Esi', 'Boateng', 'KG 1', 'Kwame', '0555000000', 300);
        `),
      ).rejects.toThrow();
    });

    await db.exec("reset role");
    await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
    await db.exec("set role anon");
    await expect(db.query("select * from public.schools")).rejects.toThrow();
    await db.exec("reset role");

    await asUser(db, USER_A, async () => {
      await db.exec(`update public.profiles set is_platform_admin = true where id = '${USER_A}'`);
      const flag = await db.query<{ is_platform_admin: boolean }>(`select is_platform_admin from public.profiles where id = '${USER_A}'`);
      expect(flag.rows[0].is_platform_admin).toBe(false);
      await db.exec(`
        insert into public.payment_links (school_id, user_id, student_id, reference, amount, authorization_url, status)
        values ('${schoolA}', '${USER_A}', 'S1', 'slgh.test.one', 10, 'https://checkout.paystack.com/test', 'pending');
      `);
      await expect(
        db.exec(`
          insert into public.payment_links (school_id, user_id, student_id, reference, amount, authorization_url, status)
          values ('${schoolA}', '${USER_A}', 'S1', 'slgh.test.paid', 10, 'https://checkout.paystack.com/paid', 'paid');
        `),
      ).rejects.toThrow(/marked paid only by the server/);
    });

    await asUser(db, USER_B, async () => {
      const links = await db.query("select reference from public.payment_links");
      expect(links.rows).toEqual([]);
    });

    await db.exec("reset role");
    await db.exec("set role anon");
    await expect(db.query("select * from public.payment_links")).rejects.toThrow();
    await db.exec("reset role");

    await asUser(db, USER_A, async () => {
      await db.exec(`update public.schools set term = 'Term 2' where id = '${schoolA}'`);
      const freshTerm = await db.query<{ balance: string; fee_status: string; term: string }>(
        `select s.balance::text, s.fee_status, p.term
         from public.student_fee_status s
         join public.payments p on p.id = 'P1'
         where s.id = 'S1'`,
      );
      expect(freshTerm.rows[0]).toMatchObject({ balance: "400.00", fee_status: "owing", term: "Term 1" });
      await db.exec(`
        insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id, term, academic_year)
        values ('P4', '${schoolA}', '${USER_A}', 'S1', 'Kojo Mensah', 'Basic 4', 400, 'Cash', '2027-01-10', 'SL-4', 'Term 1', '2026/2027');
      `);
      const stamped = await db.query<{ term: string; balance: string }>(
        `select p.term, s.balance::text as balance
         from public.payments p
         join public.student_fee_status s on s.id = 'S1'
         where p.id = 'P4'`,
      );
      expect(stamped.rows[0]).toEqual({ term: "Term 2", balance: "0.00" });
      await db.exec(`update public.payments set status = 'void', void_reason = 'Recorded twice' where id = 'P4'`);
      const voided = await db.query<{ status: string; void_reason: string; voided_by: string; balance: string }>(
        `select p.status, p.void_reason, p.voided_by::text, s.balance::text as balance
         from public.payments p
         join public.student_fee_status s on s.id = 'S1'
         where p.id = 'P4'`,
      );
      expect(voided.rows[0]).toMatchObject({ status: "void", void_reason: "Recorded twice", voided_by: USER_A, balance: "400.00" });
      await expect(db.exec(`update public.payments set amount = 1 where id = 'P1'`)).rejects.toThrow();
      await expect(db.exec(`update public.payments set status = 'void' where id = 'P1'`)).rejects.toThrow(/void reason/);
      await expect(db.exec(`delete from public.students where id = 'S1'`)).rejects.toThrow(/payment history/);
      const kept = await db.query<{ count: string }>(`select count(*)::text as count from public.payments where student_id = 'S1'`);
      expect(kept.rows[0].count).toBe("3");
      await db.exec(`
        insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
        values ('S-EMPTY', '${schoolA}', '${USER_A}', 'Esi', 'Boateng', 'KG 1', 'Kwame', '0555000000', 300);
        delete from public.students where id = 'S-EMPTY';
        update public.students set archived_at = now(), archived_by = '${USER_A}' where id = 'S1';
      `);
      const archived = await db.query<{ balance: string; archived_at: string | null }>(
        `select s.balance::text, st.archived_at::text
         from public.student_fee_status s
         join public.students st on st.id = s.id
         where s.id = 'S1'`,
      );
      expect(archived.rows[0].balance).toBe("400.00");
      expect(archived.rows[0].archived_at).toBeTruthy();
      await expect(
        db.exec(`
          insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
          values ('P5', '${schoolA}', '${USER_A}', 'S1', 'Kojo Mensah', 'Basic 4', 10, 'Cash', '2027-01-11', 'SL-5');
        `),
      ).rejects.toThrow(/archived/);
    });

    await asUser(db, USER_B, async () => {
      await db.exec(`update public.payments set status = 'void', void_reason = 'Not mine' where id = 'P1'`);
      const seen = await db.query(`select id from public.payments where id = 'P1'`);
      expect(seen.rows).toEqual([]);
    });

    await asUser(db, USER_A, async () => {
      const untouched = await db.query<{ status: string }>(`select status from public.payments where id = 'P1'`);
      expect(untouched.rows[0].status).toBe("recorded");
      const schoolB = "00000000-0000-4000-8000-000000000099";
      const imported = await db.query<{ id: string; school_id: string }>(
        `insert into public.statement_imports (school_id, user_id, file_name, provider, row_count, matched_count, posted_count, skipped_count, already_recorded_count)
         values ('${schoolB}', '${USER_B}', 'momo.csv', 'mtn', 3, 2, 1, 1, 1)
         returning id, school_id::text`,
      );
      expect(imported.rows[0].school_id).toBe(schoolA);
      await db.exec(`
        insert into public.statement_import_rows (import_id, school_id, user_id, txn_id, amount, paid_on, narration, outcome, confidence, reason)
        values ('${imported.rows[0].id}', '${schoolB}', '${USER_B}', 'MM-1', 250, '2026-12-01', 'Ama Owusu', 'posted', 'high', 'Matched Ama Owusu');
      `);
    });

    await asUser(db, USER_B, async () => {
      const imports = await db.query("select id from public.statement_imports");
      const rows = await db.query("select id from public.statement_import_rows");
      expect(imports.rows).toEqual([]);
      expect(rows.rows).toEqual([]);
    });

    await db.exec("reset role");
    await db.exec("set role anon");
    await expect(db.query("select * from public.statement_imports")).rejects.toThrow();
    await db.exec("reset role");

    const portalToken = "portalTokenForRlsTest000000000000000000001";
    const portalHash = createHash("sha256").update(portalToken, "utf8").digest("hex");
    await asUser(db, USER_A, async () => {
      await db.exec(`update public.students set archived_at = null, archived_by = null where id = 'S1'`);
      await db.exec(`
        insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
        values ('S-PORTAL', '${schoolA}', '${USER_A}', 'Ama', 'Owusu', 'Basic 2', 'Yaa Owusu', '0202002200', 350);
        insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
        values ('P-PORTAL', '${schoolA}', '${USER_A}', 'S-PORTAL', 'Ama Owusu', 'Basic 2', 100, 'Cash', '2026-12-01', 'SL-PORTAL');
        insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
        values ('P-VOIDP', '${schoolA}', '${USER_A}', 'S-PORTAL', 'Ama Owusu', 'Basic 2', 20, 'Cash', '2026-12-02', 'SL-VOIDP');
        update public.payments set status = 'void', void_reason = 'Entered twice' where id = 'P-VOIDP';
        insert into public.parent_portal_links (school_id, user_id, student_id, token_hash)
        values ('${schoolA}', '${USER_A}', 'S-PORTAL', '${portalHash}');
      `);
    });

    await asUser(db, USER_B, async () => {
      const links = await db.query("select id from public.parent_portal_links");
      expect(links.rows).toEqual([]);
    });

    await db.exec("reset role");
    await db.exec("set role anon");
    await expect(db.query("select * from public.parent_portal_links")).rejects.toThrow();
    await expect(db.query(`select public.parent_portal_snapshot('${portalHash}')`)).rejects.toThrow();
    await db.exec("reset role");

    await db.exec("set role service_role");
    const snapshot = await db.query<{ data: Record<string, unknown> }>(
      `select public.parent_portal_snapshot('${portalHash}') as data`,
    );
    const data = snapshot.rows[0].data;
    expect(data.studentName).toBe("Ama Owusu");
    expect(data.amountPaid).toBe(100);
    expect(JSON.stringify(data)).not.toContain("0202002200");
    expect(JSON.stringify(data)).not.toContain("Yaa Owusu");
    expect(JSON.stringify(data)).not.toContain("P-VOIDP");
    expect(JSON.stringify(data)).not.toContain("Kojo Mensah");
    const missing = await db.query<{ data: unknown }>(
      `select public.parent_portal_snapshot('${"a".repeat(64)}') as data`,
    );
    expect(missing.rows[0].data).toBeNull();
    await db.exec("reset role");

    await asUser(db, USER_A, async () => {
      await db.exec(`update public.parent_portal_links set revoked_at = now() where token_hash = '${portalHash}'`);
    });
    await db.exec("set role service_role");
    const revoked = await db.query<{ data: unknown }>(
      `select public.parent_portal_snapshot('${portalHash}') as data`,
    );
    expect(revoked.rows[0].data).toBeNull();
    await db.exec("reset role");

    await db.close();
  });
});

async function asUser<T>(db: PGlite, userId: string, run: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false); set role authenticated;`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
  }
}
