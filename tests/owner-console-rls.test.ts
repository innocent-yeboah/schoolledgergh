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

describe("owner console RLS", () => {
  it("keeps events append-only, school-scoped, and closed to anon", async () => {
    const db = new PGlite();
    const migrationDir = new URL("../supabase/migrations/", import.meta.url);
    const migrations = readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort();
    expect(migrations).toContain("20261229120000_parent_fee_portal.sql");
    expect(migrations).toContain("20261229140000_pending_school_registration.sql");
    expect(migrations.indexOf("20261229120000_parent_fee_portal.sql")).toBeLessThan(
      migrations.indexOf("20261229130000_owner_console.sql"),
    );
    expect(migrations.indexOf("20261229130000_owner_console.sql")).toBeLessThan(
      migrations.indexOf("20261229140000_pending_school_registration.sql"),
    );
    expect(migrations.indexOf("20261229140000_pending_school_registration.sql")).toBeLessThan(
      migrations.indexOf("20261229150000_staff_roles_and_student_imports.sql"),
    );
    expect(migrations.indexOf("20261229150000_staff_roles_and_student_imports.sql")).toBeLessThan(
      migrations.indexOf("20261229160000_paystack_school_subaccounts.sql"),
    );
    await db.exec(preamble);
    for (const name of migrations) {
      await db.exec(readFileSync(new URL(name, migrationDir), "utf8"));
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
      return inserted.rows[0].id;
    });

    await asUser(db, USER_B, async () => {
      await db.exec(
        `insert into public.schools (user_id, name, term, academic_year)
         values ('${USER_B}', 'Kojo School', 'Term 1', '2026/2027')`,
      );
    });

    await db.exec("reset role");
    const events = await db.query<{ event_type: string; school_id: string | null }>(
      "select event_type, school_id::text from public.platform_events order by occurred_at",
    );
    expect(events.rows.some((row) => row.event_type === "sign_up")).toBe(true);
    expect(events.rows.some((row) => row.event_type === "school_created" && row.school_id === schoolA)).toBe(true);

    await asUser(db, USER_A, async () => {
      const plan = await db.query<{ plan: string; account_status: string }>(
        `select plan, account_status from public.schools where id = '${schoolA}'`,
      );
      expect(plan.rows[0]).toEqual({ plan: "pilot", account_status: "pilot" });
      await db.exec(`update public.schools set plan = 'annual', account_status = 'active' where id = '${schoolA}'`);
      const frozen = await db.query<{ plan: string; account_status: string }>(
        `select plan, account_status from public.schools where id = '${schoolA}'`,
      );
      expect(frozen.rows[0]).toEqual({ plan: "pilot", account_status: "pilot" });

      await db.exec(`
        insert into public.students (id, school_id, user_id, first_name, last_name, class_name, parent_name, parent_phone, term_fee)
        values ('S-PORTAL', '${schoolA}', '${USER_A}', 'Ama', 'Owusu', 'Basic 2', 'Yaa Owusu', '0202002200', 350);
      `);
      const tokenHash = createHash("sha256").update("owner-console-portal-token", "utf8").digest("hex");
      const link = await db.query<{ id: string }>(
        `insert into public.parent_portal_links (school_id, user_id, student_id, token_hash)
         values ('${schoolA}', '${USER_A}', 'S-PORTAL', '${tokenHash}') returning id::text`,
      );
      await db.exec(`update public.parent_portal_links set revoked_at = now() where id = '${link.rows[0].id}'`);
      const portalEvents = await db.query<{ event_type: string }>(
        `select event_type from public.platform_events where school_id = '${schoolA}' and event_type like 'portal_link_%' order by event_type`,
      );
      expect(portalEvents.rows.map((row) => row.event_type)).toEqual(["portal_link_created", "portal_link_revoked"]);

      const own = await db.query<{ school_id: string }>("select school_id::text from public.platform_events");
      expect(own.rows.length).toBeGreaterThan(0);
      expect(own.rows.every((row) => row.school_id === schoolA)).toBe(true);

      await expect(
        db.exec(`insert into public.platform_events (event_type, summary) values ('sign_in', 'forged')`),
      ).rejects.toThrow();
      await expect(db.exec(`update public.platform_events set summary = 'changed'`)).rejects.toThrow();
      await expect(db.exec(`delete from public.platform_events`)).rejects.toThrow();
      await expect(db.query("select * from public.app_errors")).rejects.toThrow();
    });

    await asUser(db, USER_B, async () => {
      const seen = await db.query<{ school_id: string }>(
        `select school_id::text from public.platform_events where school_id = '${schoolA}'`,
      );
      expect(seen.rows).toEqual([]);
    });

    await db.exec("reset role");
    await db.exec("set role anon");
    await expect(db.query("select * from public.platform_events")).rejects.toThrow();
    await expect(db.query("select * from public.app_errors")).rejects.toThrow();
    await db.exec("reset role");

    await db.exec("set role service_role");
    await db.exec(`insert into public.platform_events (event_type, summary, source) values ('sign_in', 'A user signed in.', 'app')`);
    await expect(db.exec(`update public.platform_events set summary = 'nope' where event_type = 'sign_in'`)).rejects.toThrow();
    await expect(db.exec(`delete from public.app_errors`)).rejects.toThrow();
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
