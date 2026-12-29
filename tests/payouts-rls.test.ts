import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const OWNER = "11111111-1111-4111-8111-111111111111";
const BURSAR = "22222222-2222-4222-8222-222222222222";
const VIEWER = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";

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

describe("school payout RLS", () => {
  it("lets school staff read payout status and blocks browser writes", async () => {
    const db = new PGlite();
    const migrationDir = new URL("../supabase/migrations/", import.meta.url);
    const migrations = readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort();
    expect(migrations.at(-1)).toBe("20261229160000_paystack_school_subaccounts.sql");
    await db.exec(preamble);
    for (const name of migrations) {
      await db.exec(readFileSync(new URL(name, migrationDir), "utf8"));
    }

    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data) values
        ('${OWNER}', 'owner@school.test', '{"full_name":"Ama Owner"}'),
        ('${BURSAR}', 'bursar@school.test', '{"full_name":"Kojo Bursar"}'),
        ('${VIEWER}', 'viewer@school.test', '{"full_name":"Esi Viewer"}'),
        ('${OTHER}', 'other@school.test', '{"full_name":"Yaw Other"}');
    `);

    const schoolId = await asUser(db, OWNER, async () => {
      const inserted = await db.query<{ id: string }>(
        `insert into public.schools (user_id, name, admin_name, email, term, academic_year)
         values ('${OWNER}', 'Ama School', 'Ama Owner', 'owner@school.test', 'Term 1', '2026/2027') returning id`,
      );
      return inserted.rows[0].id;
    });

    await db.exec("reset role");
    await db.exec(`
      insert into public.school_members (school_id, user_id, role, full_name, email) values
        ('${schoolId}', '${BURSAR}', 'bursar', 'Kojo Bursar', 'bursar@school.test'),
        ('${schoolId}', '${VIEWER}', 'viewer', 'Esi Viewer', 'viewer@school.test');
      insert into public.schools (user_id, name, term, academic_year)
        values ('${OTHER}', 'Other School', 'Term 1', '2026/2027');
      insert into public.school_payouts (
        school_id, subaccount_code, bank_code, bank_name, account_number_masked, account_name,
        status, percentage_charge, confirmed_at, verified_at
      ) values (
        '${schoolId}', 'ACCT_amaschool', '040100', 'GCB Bank Limited', '******6047', 'AMA SCHOOL',
        'verified', 0, now(), now()
      );
    `);

    await asUser(db, BURSAR, async () => {
      const seen = await db.query<{ status: string; account_number_masked: string }>(
        `select status, account_number_masked from public.school_payouts where school_id = '${schoolId}'`,
      );
      expect(seen.rows[0]).toMatchObject({ status: "verified", account_number_masked: "******6047" });
      await expect(
        db.exec(`update public.school_payouts set account_name = 'HACKED' where school_id = '${schoolId}'`),
      ).rejects.toThrow();
    });

    await asUser(db, VIEWER, async () => {
      const seen = await db.query(`select status from public.school_payouts where school_id = '${schoolId}'`);
      expect(seen.rows).toHaveLength(1);
      await expect(
        db.exec(`
          insert into public.school_payouts (school_id, status, percentage_charge)
          values ('${schoolId}', 'verified', 0)
        `),
      ).rejects.toThrow();
    });

    await asUser(db, OTHER, async () => {
      const seen = await db.query(`select school_id from public.school_payouts`);
      expect(seen.rows).toEqual([]);
    });

    await db.exec("set role anon");
    await expect(db.query("select * from public.school_payouts")).rejects.toThrow();
    await db.exec("reset role");

    await db.exec(`
      insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
      values ('S-AMA', '${schoolId}', '${OWNER}', 'Ama', 'Owusu', 'Basic 2', 'Yaa Owusu', '0202002200', 350);
      insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id, term, academic_year)
      values ('P-PAYSTACK', '${schoolId}', '${OWNER}', 'S-AMA', 'Ama Owusu', 'Basic 2', 50, 'Paystack', '2026-12-29', 'slgh.parent.1', 'Term 1', '2026/2027');
    `);
    const event = await db.query<{ actor_user_id: string | null; actor_email: string; summary: string }>(
      `select actor_user_id::text, actor_email, summary from public.platform_events where dedupe_key = 'payment_recorded:P-PAYSTACK'`,
    );
    expect(event.rows[0].actor_user_id).toBeNull();
    expect(event.rows[0].actor_email).toBe("Paystack webhook");
    expect(event.rows[0].summary).toMatch(/Parent Paystack payment/);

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
