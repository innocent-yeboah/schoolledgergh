-- Staff roles, school invites, and student CSV/Excel import audit.
--
-- Apply after 20261229140000_pending_school_registration.sql.
-- This file does not drop tables, does not delete ledger rows, and does not
-- loosen tenant isolation. Existing school owners keep full access.
--
-- Access model:
--   * each existing school owner is backfilled as school_members.role = 'owner'
--   * a user still belongs to one school
--   * owner: everything, including staff
--   * bursar: students, payments, voids, imports, reminders, feeding, parent links
--   * viewer: read and export only
--   * schools.user_id stays the original owner login so the currently deployed
--     app keeps working after this migration and before the new app is deployed
--   * child-row user_id becomes the acting staff member on new writes
--   * anon still has no table grants
--
-- Safe with currently deployed code:
--   Owners still match schools.user_id and existing rows keep that user_id.
--   Apply this file to production wfzalcdhlvwcgvnadlle BEFORE merging the app
--   change. The new app queries school_members and will fail until this file
--   is applied. Do not apply it from this repository run.

-- ---------------------------------------------------------------------------
-- Membership and invites
-- ---------------------------------------------------------------------------

create table public.school_members (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  role text not null,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint school_members_role check (role in ('owner', 'bursar', 'viewer')),
  constraint school_members_name_len check (char_length(full_name) <= 160),
  constraint school_members_email_len check (char_length(email) <= 320),
  constraint school_members_school_user unique (school_id, user_id)
);

comment on table public.school_members is
  'One login belongs to one school. Role is owner, bursar, or viewer.';

create index school_members_school_idx on public.school_members (school_id, role);

create table public.school_invites (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  email text not null,
  role text not null,
  invited_by uuid not null references auth.users (id) on delete restrict,
  status text not null default 'pending',
  expires_at timestamptz not null default (pg_catalog.now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint school_invites_role check (role in ('bursar', 'viewer')),
  constraint school_invites_status check (status in ('pending', 'accepted', 'revoked', 'expired')),
  constraint school_invites_email_len check (char_length(btrim(email)) between 3 and 320)
);

comment on table public.school_invites is
  'Pending staff invites. The invitee joins the inviting school with the chosen role.';

create unique index school_invites_pending_email_idx
  on public.school_invites (school_id, lower(email))
  where status = 'pending';

create index school_invites_email_idx
  on public.school_invites (lower(email), status);

create table public.student_imports (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete restrict,
  file_name text not null,
  row_count integer not null default 0,
  created_count integer not null default 0,
  skipped_count integer not null default 0,
  duplicate_count integer not null default 0,
  created_at timestamptz not null default pg_catalog.now(),
  constraint student_imports_file_name_len check (char_length(btrim(file_name)) between 1 and 240),
  constraint student_imports_counts check (
    row_count >= 0 and created_count >= 0 and skipped_count >= 0 and duplicate_count >= 0
  )
);

comment on table public.student_imports is
  'Audit of each student CSV or Excel import. Re-uploads skip students already on the roll.';

create table public.student_import_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.student_imports (id) on delete cascade,
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete restrict,
  row_number integer not null,
  student_id text references public.students (id) on delete set null,
  outcome text not null,
  reason text not null default '',
  created_at timestamptz not null default pg_catalog.now(),
  constraint student_import_rows_outcome check (outcome in ('created', 'skipped', 'duplicate')),
  constraint student_import_rows_reason_len check (char_length(reason) <= 500)
);

create index student_imports_school_created_idx
  on public.student_imports (school_id, created_at desc);

create index student_import_rows_import_idx
  on public.student_import_rows (import_id);

-- ---------------------------------------------------------------------------
-- Membership helpers. SECURITY DEFINER so policies can read membership
-- without recursive RLS on school_members. Each function checks auth.uid().
-- ---------------------------------------------------------------------------

create or replace function private.auth_school_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.school_id
  from public.school_members m
  where m.user_id = (select auth.uid())
  limit 1;
$$;

create or replace function private.auth_school_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.school_members m
  where m.user_id = (select auth.uid())
  limit 1;
$$;

create or replace function private.is_school_member(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.school_members m
    where m.school_id = p_school_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.can_write_school(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.school_members m
    where m.school_id = p_school_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'bursar')
  );
$$;

create or replace function private.is_school_owner(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.school_members m
    where m.school_id = p_school_id
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  );
$$;

create or replace function private.normalize_gh_phone(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  digits text;
begin
  digits := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if digits like '233%' and char_length(digits) = 12 then
    return digits;
  end if;
  if digits like '0%' and char_length(digits) = 10 then
    return '233' || substr(digits, 2);
  end if;
  if char_length(digits) = 9 then
    return '233' || digits;
  end if;
  return null;
end;
$$;

create or replace function private.student_match_key(
  p_first text,
  p_last text,
  p_class text,
  p_phone text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(coalesce(p_first, ''))) || '|' ||
         lower(btrim(coalesce(p_last, ''))) || '|' ||
         btrim(coalesce(p_class, '')) || '|' ||
         coalesce(private.normalize_gh_phone(p_phone), lower(btrim(coalesce(p_phone, ''))));
$$;

revoke all on function private.auth_school_id() from public, anon;
revoke all on function private.auth_school_role() from public, anon;
revoke all on function private.is_school_member(uuid) from public, anon;
revoke all on function private.can_write_school(uuid) from public, anon;
revoke all on function private.is_school_owner(uuid) from public, anon;
revoke all on function private.normalize_gh_phone(text) from public, anon, authenticated;
revoke all on function private.student_match_key(text, text, text, text) from public, anon, authenticated;

grant usage on schema private to authenticated;
grant execute on function private.auth_school_id() to authenticated;
grant execute on function private.auth_school_role() to authenticated;
grant execute on function private.is_school_member(uuid) to authenticated;
grant execute on function private.can_write_school(uuid) to authenticated;
grant execute on function private.is_school_owner(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Backfill owners, then keep membership in sync when a school is created
-- ---------------------------------------------------------------------------

insert into public.school_members (school_id, user_id, role, full_name, email)
select
  s.id,
  s.user_id,
  'owner',
  coalesce(nullif(btrim(s.admin_name), ''), ''),
  coalesce(s.email, '')
from public.schools s
on conflict (user_id) do nothing;

create or replace function private.ensure_school_owner_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.school_members (school_id, user_id, role, full_name, email)
  values (
    new.id,
    new.user_id,
    'owner',
    coalesce(new.admin_name, ''),
    coalesce(new.email, '')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke all on function private.ensure_school_owner_member() from public, anon, authenticated;

drop trigger if exists schools_ensure_owner_member on public.schools;
create trigger schools_ensure_owner_member
  after insert on public.schools
  for each row execute function private.ensure_school_owner_member();

create trigger school_members_touch_updated_at
  before update on public.school_members
  for each row execute function private.touch_updated_at();

-- Stamp acting user on writes so a bursar is recorded even if a client
-- still sends the school owner's user_id.
create or replace function private.stamp_acting_user()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role') then
    if auth.uid() is null then
      raise exception 'Sign in required';
    end if;
    new.user_id := auth.uid();
  elsif new.user_id is null then
    raise exception 'user_id is required';
  end if;
  return new;
end;
$$;

create or replace function private.stamp_student_archive()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.archived_at is not null and old.archived_at is null then
    if current_user not in ('postgres', 'supabase_admin', 'service_role') then
      new.archived_by := auth.uid();
    elsif new.archived_by is null then
      raise exception 'archived_by is required';
    end if;
  end if;
  if new.archived_at is null then
    new.archived_by := null;
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_acting_user() from public, anon, authenticated;
revoke all on function private.stamp_student_archive() from public, anon, authenticated;

drop trigger if exists students_stamp_acting_user on public.students;
create trigger students_stamp_acting_user
  before insert on public.students
  for each row execute function private.stamp_acting_user();

drop trigger if exists payments_stamp_acting_user on public.payments;
create trigger payments_stamp_acting_user
  before insert on public.payments
  for each row execute function private.stamp_acting_user();

drop trigger if exists feeding_stamp_acting_user on public.feeding_marks;
create trigger feeding_stamp_acting_user
  before insert on public.feeding_marks
  for each row execute function private.stamp_acting_user();

drop trigger if exists message_log_stamp_acting_user on public.message_log;
create trigger message_log_stamp_acting_user
  before insert on public.message_log
  for each row execute function private.stamp_acting_user();

drop trigger if exists payment_links_stamp_acting_user on public.payment_links;
create trigger payment_links_stamp_acting_user
  before insert on public.payment_links
  for each row execute function private.stamp_acting_user();

drop trigger if exists students_stamp_archive on public.students;
create trigger students_stamp_archive
  before update on public.students
  for each row execute function private.stamp_student_archive();

-- Look up the signed-in school through membership, not schools.user_id.
create or replace function private.stamp_statement_import()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  school uuid;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    if new.user_id is null or new.school_id is null then
      raise exception 'school_id and user_id are required';
    end if;
  else
    if auth.uid() is null then
      raise exception 'Sign in required to import a statement';
    end if;
    if not private.can_write_school(private.auth_school_id()) then
      raise exception 'Only the owner or bursar can import a statement';
    end if;
    new.user_id := auth.uid();
    school := private.auth_school_id();
    if school is null then
      raise exception 'Create your school before importing a statement';
    end if;
    new.school_id := school;
  end if;

  new.file_name := btrim(new.file_name);
  if new.provider is null or btrim(new.provider) = '' then
    new.provider := 'unknown';
  end if;
  return new;
end;
$$;

create or replace function private.stamp_statement_import_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent public.statement_imports%rowtype;
begin
  select *
    into parent
  from public.statement_imports i
  where i.id = new.import_id;

  if parent.id is null then
    raise exception 'Statement import not found';
  end if;

  if current_user not in ('postgres', 'supabase_admin', 'service_role') then
    if auth.uid() is null or parent.user_id is distinct from auth.uid() then
      raise exception 'Statement import not found';
    end if;
  end if;

  new.school_id := parent.school_id;
  new.user_id := parent.user_id;
  new.txn_id := btrim(new.txn_id);
  new.narration := left(coalesce(new.narration, ''), 500);
  new.payer_phone := left(coalesce(new.payer_phone, ''), 32);
  new.reason := left(coalesce(new.reason, ''), 500);
  new.confidence := left(coalesce(new.confidence, ''), 16);
  return new;
end;
$$;

create or replace function private.stamp_parent_portal_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  school uuid;
  enrolled text;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    if new.user_id is null or new.school_id is null then
      raise exception 'school_id and user_id are required';
    end if;
  else
    if auth.uid() is null then
      raise exception 'Sign in required to create a parent link';
    end if;
    if not private.can_write_school(private.auth_school_id()) then
      raise exception 'Only the owner or bursar can create a parent link';
    end if;
    new.user_id := auth.uid();
    school := private.auth_school_id();
    if school is null then
      raise exception 'Create your school before creating a parent link';
    end if;
    new.school_id := school;
  end if;

  select st.id
    into enrolled
  from public.students st
  where st.id = new.student_id
    and st.school_id = new.school_id;

  if enrolled is null then
    raise exception 'That student is not on this school roll';
  end if;

  new.token_hash := lower(btrim(new.token_hash));
  if new.expires_at is null then
    new.expires_at := pg_catalog.now() + interval '180 days';
  end if;
  new.revoked_at := null;
  new.last_used_at := null;
  return new;
end;
$$;

-- complete_pending_school_registration still inserts schools.user_id = auth.uid().
-- The owner-member trigger then adds the membership row. Invited staff never
-- call this path once accept_school_invite() has joined them to a school.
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

  select m.school_id
    into existing
  from public.school_members m
  where m.user_id = uid;

  if existing is not null then
    delete from public.pending_school_registrations where user_id = uid;
    return existing;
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
    user_id, name, admin_name, phone, email, term, academic_year,
    feeding_fee, class_fees, tpl_payment, tpl_reminder
  ) values (
    uid, pending.name, pending.admin_name, pending.phone, pending.email,
    pending.term, pending.academic_year, 15,
    '{
      "Creche": 250, "Nursery": 280, "KG 1": 300, "KG 2": 300,
      "Basic 1": 350, "Basic 2": 350, "Basic 3": 350, "Basic 4": 400,
      "Basic 5": 400, "Basic 6": 400, "Basic 7": 500, "Basic 8": 500, "Basic 9": 500
    }'::jsonb,
    '', ''
  )
  returning id into new_id;

  delete from public.pending_school_registrations where user_id = uid;
  return new_id;
exception
  when unique_violation then
    select coalesce(
      (select m.school_id from public.school_members m where m.user_id = uid),
      (select s.id from public.schools s where s.user_id = uid)
    ) into existing;
    delete from public.pending_school_registrations where user_id = uid;
    return existing;
end;
$$;

revoke all on function public.complete_pending_school_registration() from public, anon;
grant execute on function public.complete_pending_school_registration() to authenticated, service_role;

-- Invitee joins the school that invited their email. Never trusts a client school id.
create or replace function public.accept_school_invite()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  user_email text;
  invite public.school_invites%rowtype;
  existing uuid;
  profile_name text;
begin
  if uid is null then
    raise exception 'Sign in required';
  end if;

  select m.school_id into existing
  from public.school_members m
  where m.user_id = uid;
  if existing is not null then
    return null;
  end if;

  select lower(btrim(coalesce(u.email, ''))), coalesce(p.full_name, '')
    into user_email, profile_name
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = uid;

  if user_email is null or user_email = '' then
    return null;
  end if;

  select *
    into invite
  from public.school_invites i
  where lower(i.email) = user_email
    and i.status = 'pending'
    and i.expires_at > pg_catalog.now()
  order by i.created_at desc
  limit 1;

  if invite.id is null then
    update public.school_invites
      set status = 'expired'
    where lower(email) = user_email
      and status = 'pending'
      and expires_at <= pg_catalog.now();
    return null;
  end if;

  insert into public.school_members (school_id, user_id, role, full_name, email)
  values (invite.school_id, uid, invite.role, profile_name, user_email);

  update public.school_invites
    set status = 'accepted',
        accepted_at = pg_catalog.now(),
        accepted_user_id = uid
  where id = invite.id;

  delete from public.pending_school_registrations where user_id = uid;
  return invite.school_id;
end;
$$;

revoke all on function public.accept_school_invite() from public, anon;
grant execute on function public.accept_school_invite() to authenticated, service_role;

-- Single-transaction student import. school_id comes from membership.
create or replace function public.import_students(p_file_name text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  school uuid;
  role text;
  file_name text;
  item jsonb;
  idx integer := 0;
  first_name text;
  last_name text;
  class_name text;
  gender text;
  parent_name text;
  parent_phone text;
  parent_email text;
  term_fee numeric;
  skip_row boolean;
  new_id text;
  n_created integer := 0;
  n_skipped integer := 0;
  n_duplicate integer := 0;
  import_id uuid;
  seen text[] := '{}';
  match_key text;
  allowed text[] := array['Creche','Nursery','KG 1','KG 2','Basic 1','Basic 2','Basic 3','Basic 4','Basic 5','Basic 6','Basic 7','Basic 8','Basic 9'];
begin
  if uid is null then
    raise exception 'Sign in required';
  end if;

  school := private.auth_school_id();
  role := private.auth_school_role();
  if school is null then
    raise exception 'Create your school before importing students';
  end if;
  if role is null or role not in ('owner', 'bursar') then
    raise exception 'Only the owner or bursar can import students';
  end if;

  file_name := left(btrim(coalesce(p_file_name, '')), 240);
  if file_name = '' then
    file_name := 'students.csv';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Student rows are required';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'Import at most 1000 students at a time';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'The file has no student rows';
  end if;

  insert into public.student_imports (school_id, user_id, file_name, row_count)
  values (school, uid, file_name, jsonb_array_length(p_rows))
  returning id into import_id;

  for item in select value from jsonb_array_elements(p_rows)
  loop
    idx := idx + 1;
    skip_row := coalesce((item ->> 'skip')::boolean, false);
    first_name := left(btrim(regexp_replace(coalesce(item ->> 'firstName', ''), '^[=+\-@\t\r]+', '')), 80);
    last_name := left(btrim(regexp_replace(coalesce(item ->> 'lastName', ''), '^[=+\-@\t\r]+', '')), 80);
    class_name := btrim(coalesce(item ->> 'className', ''));
    gender := left(btrim(coalesce(item ->> 'gender', '')), 20);
    parent_name := left(btrim(regexp_replace(coalesce(item ->> 'parentName', ''), '^[=+\-@\t\r]+', '')), 160);
    parent_phone := left(btrim(coalesce(item ->> 'parentPhone', '')), 32);
    parent_email := left(btrim(coalesce(item ->> 'parentEmail', '')), 320);
    begin
      term_fee := nullif(item ->> 'termFee', '')::numeric;
    exception when others then
      term_fee := null;
    end;

    if skip_row then
      n_skipped := n_skipped + 1;
      insert into public.student_import_rows (import_id, school_id, user_id, row_number, outcome, reason)
      values (import_id, school, uid, idx, 'skipped', 'Skipped by the bursar');
      continue;
    end if;

    if first_name = '' or last_name = '' or parent_name = '' or parent_phone = '' then
      n_skipped := n_skipped + 1;
      insert into public.student_import_rows (import_id, school_id, user_id, row_number, outcome, reason)
      values (import_id, school, uid, idx, 'skipped', 'Missing name, parent name, or parent phone');
      continue;
    end if;

    if not (class_name = any (allowed)) then
      n_skipped := n_skipped + 1;
      insert into public.student_import_rows (import_id, school_id, user_id, row_number, outcome, reason)
      values (import_id, school, uid, idx, 'skipped', 'Unknown class');
      continue;
    end if;

    if private.normalize_gh_phone(parent_phone) is null then
      n_skipped := n_skipped + 1;
      insert into public.student_import_rows (import_id, school_id, user_id, row_number, outcome, reason)
      values (import_id, school, uid, idx, 'skipped', 'Parent phone is not a Ghanaian number');
      continue;
    end if;

    match_key := private.student_match_key(first_name, last_name, class_name, parent_phone);
    if match_key = any (seen) then
      n_duplicate := n_duplicate + 1;
      insert into public.student_import_rows (import_id, school_id, user_id, row_number, outcome, reason)
      values (import_id, school, uid, idx, 'duplicate', 'Repeated in this file');
      continue;
    end if;
    seen := array_append(seen, match_key);

    if exists (
      select 1
      from public.students s
      where s.school_id = school
        and private.student_match_key(s.first_name, s.last_name, s.class_name, s.parent_phone) = match_key
    ) then
      n_duplicate := n_duplicate + 1;
      insert into public.student_import_rows (import_id, school_id, user_id, row_number, outcome, reason)
      values (import_id, school, uid, idx, 'duplicate', 'Already on this school roll');
      continue;
    end if;

    if term_fee is null or term_fee < 0 then
      select coalesce((sch.class_fees ->> class_name)::numeric, 0)
        into term_fee
      from public.schools sch
      where sch.id = school;
    end if;

    new_id := 'S' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12));
    insert into public.students (
      id, school_id, user_id, first_name, last_name, class_name, gender,
      parent_name, parent_phone, parent_email, term_fee
    ) values (
      new_id, school, uid, first_name, last_name, class_name, gender,
      parent_name, parent_phone, parent_email, term_fee
    );

    n_created := n_created + 1;
    insert into public.student_import_rows (import_id, school_id, user_id, row_number, student_id, outcome, reason)
    values (import_id, school, uid, idx, new_id, 'created', '');
  end loop;

  update public.student_imports
    set created_count = n_created,
        skipped_count = n_skipped,
        duplicate_count = n_duplicate
  where id = import_id;

  perform private.insert_platform_event(
    'student_import',
    uid,
    '',
    school,
    private.school_label(school),
    coalesce(nullif(private.school_label(school), ''), 'A school') || ' imported ' || n_created::text || ' students from ' || file_name || '.',
    jsonb_build_object(
      'import_id', import_id,
      'created_count', n_created,
      'skipped_count', n_skipped,
      'duplicate_count', n_duplicate,
      'row_count', jsonb_array_length(p_rows)
    ),
    'app',
    pg_catalog.now(),
    'student_import:' || import_id::text
  );

  return jsonb_build_object(
    'importId', import_id,
    'createdCount', n_created,
    'skippedCount', n_skipped,
    'duplicateCount', n_duplicate,
    'rowCount', jsonb_array_length(p_rows)
  );
end;
$$;

revoke all on function public.import_students(text, jsonb) from public, anon;
grant execute on function public.import_students(text, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- platform_events: allow the new activity types
-- ---------------------------------------------------------------------------

alter table public.platform_events drop constraint if exists platform_events_type;
alter table public.platform_events
  add constraint platform_events_type check (
    event_type in (
      'sign_in',
      'sign_up',
      'school_created',
      'payment_recorded',
      'payment_voided',
      'student_archived',
      'momo_import',
      'student_import',
      'reminder_sent',
      'settings_changed',
      'owner_viewed_school',
      'portal_link_created',
      'portal_link_revoked',
      'staff_invited',
      'staff_joined',
      'staff_role_changed',
      'staff_removed'
    )
  );

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.school_members enable row level security;
alter table public.school_invites enable row level security;
alter table public.student_imports enable row level security;
alter table public.student_import_rows enable row level security;
alter table public.school_members force row level security;
alter table public.school_invites force row level security;
alter table public.student_imports force row level security;
alter table public.student_import_rows force row level security;

revoke all on table public.school_members from anon, authenticated, public;
revoke all on table public.school_invites from anon, authenticated, public;
revoke all on table public.student_imports from anon, authenticated, public;
revoke all on table public.student_import_rows from anon, authenticated, public;

grant select on table public.school_members to authenticated;
grant select on table public.school_invites to authenticated;
grant select on table public.student_imports to authenticated;
grant select on table public.student_import_rows to authenticated;
grant all on table public.school_members to service_role;
grant all on table public.school_invites to service_role;
grant all on table public.student_imports to service_role;
grant all on table public.student_import_rows to service_role;

create policy school_members_select_own on public.school_members
  for select to authenticated
  using (private.is_school_member(school_id));

create policy school_invites_select_owner on public.school_invites
  for select to authenticated
  using (private.is_school_owner(school_id));

create policy student_imports_select_own on public.student_imports
  for select to authenticated
  using (private.is_school_member(school_id));

create policy student_import_rows_select_own on public.student_import_rows
  for select to authenticated
  using (private.is_school_member(school_id));

-- Schools: members read; only the owner updates settings; insert stays owner signup.
drop policy if exists schools_select_own on public.schools;
create policy schools_select_own on public.schools
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_school_member(id)
  );

drop policy if exists schools_update_own on public.schools;
create policy schools_update_own on public.schools
  for update to authenticated
  using (private.is_school_owner(id) or user_id = (select auth.uid()))
  with check (private.is_school_owner(id) or user_id = (select auth.uid()));

-- Students
drop policy if exists students_select_own on public.students;
create policy students_select_own on public.students
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists students_insert_own on public.students;
create policy students_insert_own on public.students
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_write_school(school_id)
  );

drop policy if exists students_update_own on public.students;
create policy students_update_own on public.students
  for update to authenticated
  using (private.can_write_school(school_id))
  with check (private.can_write_school(school_id));

drop policy if exists students_delete_own on public.students;
create policy students_delete_own on public.students
  for delete to authenticated
  using (private.can_write_school(school_id));

-- Payments
drop policy if exists payments_select_own on public.payments;
create policy payments_select_own on public.payments
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists payments_insert_own on public.payments;
create policy payments_insert_own on public.payments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_write_school(school_id)
    and exists (
      select 1 from public.students st
      where st.id = student_id and st.school_id = school_id
    )
  );

drop policy if exists payments_void_own on public.payments;
create policy payments_void_own on public.payments
  for update to authenticated
  using (
    status = 'recorded'
    and private.can_write_school(school_id)
  )
  with check (
    status = 'void'
    and voided_by = (select auth.uid())
    and voided_at is not null
    and char_length(btrim(void_reason)) between 1 and 500
    and private.can_write_school(school_id)
  );

-- Feeding and messages
drop policy if exists feeding_select_own on public.feeding_marks;
create policy feeding_select_own on public.feeding_marks
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists feeding_insert_own on public.feeding_marks;
create policy feeding_insert_own on public.feeding_marks
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_write_school(school_id)
    and exists (
      select 1 from public.students st
      where st.id = student_id and st.school_id = school_id
    )
  );

drop policy if exists messages_select_own on public.message_log;
create policy messages_select_own on public.message_log
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists messages_insert_own on public.message_log;
create policy messages_insert_own on public.message_log
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_write_school(school_id)
  );

-- Paystack links
drop policy if exists payment_links_select_own on public.payment_links;
create policy payment_links_select_own on public.payment_links
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists payment_links_insert_own on public.payment_links;
create policy payment_links_insert_own on public.payment_links
  for insert to authenticated
  with check (
    status = 'pending'
    and user_id = (select auth.uid())
    and private.can_write_school(school_id)
    and exists (
      select 1 from public.students st
      where st.id = student_id and st.school_id = school_id
    )
  );

-- MoMo imports
drop policy if exists statement_imports_select_own on public.statement_imports;
create policy statement_imports_select_own on public.statement_imports
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists statement_imports_insert_own on public.statement_imports;
create policy statement_imports_insert_own on public.statement_imports
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_write_school(school_id)
  );

drop policy if exists statement_import_rows_select_own on public.statement_import_rows;
create policy statement_import_rows_select_own on public.statement_import_rows
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists statement_import_rows_insert_own on public.statement_import_rows;
create policy statement_import_rows_insert_own on public.statement_import_rows
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.can_write_school(school_id)
    and exists (
      select 1 from public.statement_imports i
      where i.id = import_id
        and i.school_id = school_id
        and i.user_id = (select auth.uid())
    )
  );

-- Parent portal links
drop policy if exists parent_portal_links_select_own on public.parent_portal_links;
create policy parent_portal_links_select_own on public.parent_portal_links
  for select to authenticated
  using (private.is_school_member(school_id));

drop policy if exists parent_portal_links_insert_own on public.parent_portal_links;
create policy parent_portal_links_insert_own on public.parent_portal_links
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and revoked_at is null
    and private.can_write_school(school_id)
    and exists (
      select 1 from public.students st
      where st.id = student_id and st.school_id = school_id
    )
  );

drop policy if exists parent_portal_links_revoke_own on public.parent_portal_links;
create policy parent_portal_links_revoke_own on public.parent_portal_links
  for update to authenticated
  using (
    revoked_at is null
    and private.can_write_school(school_id)
  )
  with check (
    revoked_at is not null
    and private.can_write_school(school_id)
  );

drop policy if exists platform_events_select_own on public.platform_events;
create policy platform_events_select_own on public.platform_events
  for select to authenticated
  using (
    school_id is not null
    and private.is_school_member(school_id)
  );

-- Profiles of people in the same school can be read so activity can show names.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.school_members me
      join public.school_members them on them.school_id = me.school_id
      where me.user_id = (select auth.uid())
        and them.user_id = profiles.id
    )
  );
