-- Pending school registration: keep signup details on the server until the
-- school row exists.
--
-- Apply after 20261229130000_owner_console.sql.
-- This file does not drop tables, does not delete ledger rows, and does not
-- loosen school-scoped RLS.
--
-- Why this exists:
--   Email confirmation used to keep the new school's name, term, and year only
--   in the registering browser. The school row was created the first time that
--   browser opened /app. Platform admins are sent to /admin after sign-in, so
--   that step never ran. Confirming email on another device also lost the
--   pending details.
--
-- Access model:
--   * pending_school_registrations has forced RLS and no anon grants
--   * a signed-in user may read only their own pending row
--   * nobody except the table owner / security definer functions can INSERT,
--     UPDATE, or DELETE those rows
--   * complete_pending_school_registration() uses auth.uid() only; it never
--     accepts a school id or a user id from the client
--   * schools.user_id stays unique, so a second completion cannot create a
--     second school for the same login

create table if not exists public.pending_school_registrations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  admin_name text not null default '',
  phone text not null default '',
  email text not null default '',
  term text not null,
  academic_year text not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint pending_school_name_len check (char_length(btrim(name)) between 1 and 160),
  constraint pending_school_term_len check (char_length(btrim(term)) between 1 and 40),
  constraint pending_school_year_len check (char_length(btrim(academic_year)) between 1 and 32),
  constraint pending_school_admin_name_len check (char_length(admin_name) <= 160),
  constraint pending_school_phone_len check (char_length(phone) <= 40),
  constraint pending_school_email_len check (char_length(email) <= 320)
);

comment on table public.pending_school_registrations is
  'School details captured at sign-up. Copied into public.schools on the first authenticated visit, then removed.';

create or replace function private.pending_school_from_metadata(meta jsonb)
returns table (
  name text,
  admin_name text,
  phone text,
  email text,
  term text,
  academic_year text
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  pending jsonb;
  school_name text;
  school_term text;
  school_year text;
begin
  pending := coalesce(meta -> 'pending_school', '{}'::jsonb);
  school_name := btrim(coalesce(pending ->> 'name', meta ->> 'school_name', ''));
  school_term := btrim(coalesce(pending ->> 'term', meta ->> 'school_term', ''));
  school_year := btrim(coalesce(pending ->> 'academic_year', meta ->> 'school_academic_year', ''));
  if char_length(school_name) < 1 or char_length(school_name) > 160 then
    return;
  end if;
  if char_length(school_term) < 1 or char_length(school_term) > 40 then
    return;
  end if;
  if char_length(school_year) < 1 or char_length(school_year) > 32 then
    return;
  end if;
  name := school_name;
  admin_name := left(btrim(coalesce(pending ->> 'admin_name', pending ->> 'adminName', meta ->> 'full_name', '')), 160);
  phone := left(btrim(coalesce(pending ->> 'phone', meta ->> 'phone', '')), 40);
  email := left(btrim(coalesce(pending ->> 'email', '')), 320);
  term := school_term;
  academic_year := school_year;
  return next;
end;
$$;

revoke all on function private.pending_school_from_metadata(jsonb) from public, anon, authenticated;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pending record;
begin
  insert into public.profiles (id, full_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'phone', '')
  )
  on conflict (id) do nothing;

  select *
    into pending
  from private.pending_school_from_metadata(coalesce(new.raw_user_meta_data, '{}'::jsonb));

  if pending.name is not null then
    insert into public.pending_school_registrations (
      user_id, name, admin_name, phone, email, term, academic_year
    ) values (
      new.id,
      pending.name,
      pending.admin_name,
      pending.phone,
      coalesce(nullif(pending.email, ''), coalesce(new.email, '')),
      pending.term,
      pending.academic_year
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

create or replace function public.complete_pending_school_registration()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  existing uuid;
  pending public.pending_school_registrations%rowtype;
  meta jsonb;
  from_meta record;
  new_id uuid;
  school_email text;
begin
  if uid is null then
    raise exception 'Sign in required';
  end if;

  select s.id
    into existing
  from public.schools s
  where s.user_id = uid;

  if existing is not null then
    delete from public.pending_school_registrations where user_id = uid;
    return existing;
  end if;

  select *
    into pending
  from public.pending_school_registrations
  where user_id = uid;

  if not found then
    select coalesce(u.raw_user_meta_data, '{}'::jsonb), coalesce(u.email, '')
      into meta, school_email
    from auth.users u
    where u.id = uid;

    select *
      into from_meta
    from private.pending_school_from_metadata(coalesce(meta, '{}'::jsonb));

    if from_meta.name is null then
      return null;
    end if;

    pending.user_id := uid;
    pending.name := from_meta.name;
    pending.admin_name := from_meta.admin_name;
    pending.phone := from_meta.phone;
    pending.email := coalesce(nullif(from_meta.email, ''), school_email, '');
    pending.term := from_meta.term;
    pending.academic_year := from_meta.academic_year;
  end if;

  insert into public.schools (
    user_id,
    name,
    admin_name,
    phone,
    email,
    term,
    academic_year,
    feeding_fee,
    class_fees,
    tpl_payment,
    tpl_reminder
  ) values (
    uid,
    pending.name,
    pending.admin_name,
    pending.phone,
    pending.email,
    pending.term,
    pending.academic_year,
    15,
    '{
      "Creche": 250,
      "Nursery": 280,
      "KG 1": 300,
      "KG 2": 300,
      "Basic 1": 350,
      "Basic 2": 350,
      "Basic 3": 350,
      "Basic 4": 400,
      "Basic 5": 400,
      "Basic 6": 400,
      "Basic 7": 500,
      "Basic 8": 500,
      "Basic 9": 500
    }'::jsonb,
    '',
    ''
  )
  returning id into new_id;

  delete from public.pending_school_registrations where user_id = uid;
  return new_id;
exception
  when unique_violation then
    select s.id
      into existing
    from public.schools s
    where s.user_id = uid;
    delete from public.pending_school_registrations where user_id = uid;
    return existing;
end;
$$;

revoke all on function public.complete_pending_school_registration() from public, anon;
grant execute on function public.complete_pending_school_registration() to authenticated, service_role;

alter table public.pending_school_registrations enable row level security;
alter table public.pending_school_registrations force row level security;

revoke all on table public.pending_school_registrations from anon, authenticated, public;
grant select on table public.pending_school_registrations to authenticated;
grant all on table public.pending_school_registrations to service_role;

drop policy if exists pending_school_select_own on public.pending_school_registrations;
create policy pending_school_select_own on public.pending_school_registrations
  for select to authenticated
  using (user_id = (select auth.uid()));
