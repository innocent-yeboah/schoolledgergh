import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const USER_C = "33333333-3333-4333-8333-333333333333";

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

describe("pending school registration RLS", () => {
  it("stores signup details, completes once, and keeps pending rows private", async () => {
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
        ('${USER_A}', 'apexstacksystems@gmail.com', '{"full_name":"Ama","phone":"0244000000","pending_school":{"name":"Apex Academy","admin_name":"Ama","phone":"0244000000","email":"apexstacksystems@gmail.com","term":"Term 1","academic_year":"2026/2027"}}'),
        ('${USER_B}', 'b@school.test', '{"full_name":"Kojo","pending_school":{"name":"Kojo School","admin_name":"Kojo","term":"Term 2","academic_year":"2026/2027"}}'),
        ('${USER_C}', 'c@school.test', '{"full_name":"Esi"}');
    `);

    const pendingA = await db.query<{ name: string }>(
      `select name from public.pending_school_registrations where user_id = '${USER_A}'`,
    );
    expect(pendingA.rows[0]?.name).toBe("Apex Academy");
    const pendingC = await db.query<{ count: string }>(
      `select count(*)::text as count from public.pending_school_registrations where user_id = '${USER_C}'`,
    );
    expect(pendingC.rows[0].count).toBe("0");

    await asUser(db, USER_A, async () => {
      const own = await db.query<{ name: string }>("select name from public.pending_school_registrations");
      expect(own.rows).toEqual([{ name: "Apex Academy" }]);
      await expect(
        db.exec(
          `insert into public.pending_school_registrations (user_id, name, term, academic_year)
           values ('${USER_A}', 'Forged', 'Term 1', '2026/2027')`,
        ),
      ).rejects.toThrow();
      await expect(db.exec(`delete from public.pending_school_registrations`)).rejects.toThrow();

      const created = await db.query<{ id: string }>("select public.complete_pending_school_registration()::text as id");
      expect(created.rows[0].id).toBeTruthy();
      const again = await db.query<{ id: string }>("select public.complete_pending_school_registration()::text as id");
      expect(again.rows[0].id).toBe(created.rows[0].id);
      const schools = await db.query<{ count: string; name: string }>(
        "select count(*)::text as count, min(name) as name from public.schools",
      );
      expect(schools.rows[0]).toEqual({ count: "1", name: "Apex Academy" });
    });

    await asUser(db, USER_B, async () => {
      const seen = await db.query("select * from public.pending_school_registrations where user_id = $1", [USER_A]);
      expect(seen.rows).toEqual([]);
      const own = await db.query<{ name: string }>("select name from public.pending_school_registrations");
      expect(own.rows).toEqual([{ name: "Kojo School" }]);
    });

    await db.exec("reset role");
    await db.exec("set role anon");
    await expect(db.query("select * from public.pending_school_registrations")).rejects.toThrow();
    await expect(db.query("select public.complete_pending_school_registration()")).rejects.toThrow();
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
