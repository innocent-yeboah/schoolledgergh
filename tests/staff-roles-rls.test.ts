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

describe("staff roles and student import RLS", () => {
  it("keeps owners in charge, lets bursars write, and blocks viewers", async () => {
    const db = new PGlite();
    const migrationDir = new URL("../supabase/migrations/", import.meta.url);
    const migrations = readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort();
    expect(migrations.at(-1)).toBe("20261229150000_staff_roles_and_student_imports.sql");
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
    const owners = await db.query<{ role: string }>(`select role from public.school_members where user_id = '${OWNER}'`);
    expect(owners.rows[0].role).toBe("owner");

    await db.exec(`
      insert into public.school_members (school_id, user_id, role, full_name, email) values
        ('${schoolId}', '${BURSAR}', 'bursar', 'Kojo Bursar', 'bursar@school.test'),
        ('${schoolId}', '${VIEWER}', 'viewer', 'Esi Viewer', 'viewer@school.test');
      insert into public.schools (user_id, name, term, academic_year)
        values ('${OTHER}', 'Other School', 'Term 1', '2026/2027');
    `);

    await asUser(db, BURSAR, async () => {
      await db.exec(`
        insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
        values ('S-BURSAR', '${schoolId}', '${OWNER}', 'Efua', 'Addo', 'Basic 6', 'Kojo Addo', '0266007788', 400);
      `);
      const stamped = await db.query<{ user_id: string }>(`select user_id::text from public.students where id = 'S-BURSAR'`);
      expect(stamped.rows[0].user_id).toBe(BURSAR);
      await db.exec(`
        insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
        values ('P-BURSAR', '${schoolId}', '${BURSAR}', 'S-BURSAR', 'Efua Addo', 'Basic 6', 50, 'Cash', '2026-12-01', 'SL-BURSAR');
      `);
    });

    await asUser(db, VIEWER, async () => {
      const students = await db.query(`select id from public.students where school_id = '${schoolId}'`);
      expect(students.rows.length).toBeGreaterThan(0);
      await expect(
        db.exec(`
          insert into public.payments (id, school_id, user_id, student_id, student_name, class_name, amount, method, paid_on, txn_id)
          values ('P-VIEW', '${schoolId}', '${VIEWER}', 'S-BURSAR', 'Efua Addo', 'Basic 6', 10, 'Cash', '2026-12-02', 'SL-VIEW');
        `),
      ).rejects.toThrow();
      await expect(
        db.exec(`
          insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
          values ('S-VIEW', '${schoolId}', '${VIEWER}', 'Yaw', 'Darko', 'Basic 1', 'Abena', '0244000000', 350);
        `),
      ).rejects.toThrow();
      await db.exec(`update public.payments set status = 'void', void_reason = 'Nope' where id = 'P-BURSAR'`);
      const still = await db.query<{ status: string }>(`select status from public.payments where id = 'P-BURSAR'`);
      expect(still.rows[0].status).toBe("recorded");
    });

    await asUser(db, OTHER, async () => {
      const seen = await db.query(`select id from public.students where id = 'S-BURSAR'`);
      expect(seen.rows).toEqual([]);
    });

    await asUser(db, BURSAR, async () => {
      const imported = await db.query<{ data: { createdCount: number; duplicateCount: number } }>(
        `select public.import_students('roll.csv', '[
          {"firstName":"Ama","lastName":"Owusu","className":"Basic 4","parentName":"Yaa Owusu","parentPhone":"0244001100"},
          {"firstName":"Ama","lastName":"Owusu","className":"Basic 4","parentName":"Yaa Owusu","parentPhone":"+233244001100"}
        ]'::jsonb) as data`,
      );
      expect(imported.rows[0].data.createdCount).toBe(1);
      expect(imported.rows[0].data.duplicateCount).toBe(1);
      const again = await db.query<{ data: { createdCount: number; duplicateCount: number } }>(
        `select public.import_students('roll.csv', '[
          {"firstName":"Ama","lastName":"Owusu","className":"Basic 4","parentName":"Yaa Owusu","parentPhone":"233244001100"}
        ]'::jsonb) as data`,
      );
      expect(again.rows[0].data.createdCount).toBe(0);
      expect(again.rows[0].data.duplicateCount).toBe(1);
    });

    await asUser(db, VIEWER, async () => {
      await expect(
        db.query(`select public.import_students('roll.csv', '[{"firstName":"Kofi","lastName":"Asare","className":"Basic 9","parentName":"Efua","parentPhone":"0501239876"}]'::jsonb)`),
      ).rejects.toThrow(/owner or bursar/);
    });

    await db.exec(`
      insert into public.school_invites (school_id, email, role, invited_by, status)
      values ('${schoolId}', 'newbursar@school.test', 'bursar', '${OWNER}', 'pending');
    `);
    await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('55555555-5555-4555-8555-555555555555', 'newbursar@school.test', '{"full_name":"New Bursar"}')`);
    await asUser(db, "55555555-5555-4555-8555-555555555555", async () => {
      const accepted = await db.query<{ id: string }>(`select public.accept_school_invite()::text as id`);
      expect(accepted.rows[0].id).toBe(schoolId);
    });
    const joined = await db.query<{ role: string }>(`select role from public.school_members where email = 'newbursar@school.test'`);
    expect(joined.rows[0].role).toBe("bursar");

    const staffCount = await db.query<{ count: string }>(`select count(*)::text as count from public.school_members where school_id = '${schoolId}'`);
    expect(Number(staffCount.rows[0].count)).toBeGreaterThanOrEqual(4);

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
