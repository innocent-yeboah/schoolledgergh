-- Owner console: platform events, school plan/status, and server error capture.
--
-- Apply after 20261229120000_parent_fee_portal.sql.
-- This file does not drop tables, does not delete ledger rows, and does not
-- loosen school-scoped RLS. Parent-portal tables stay as they are; this
-- migration only adds append-only activity rows when a parent link is created
-- or revoked.
--
-- Access model:
--   * platform_events and app_errors have forced RLS and no anon grants
--   * school users may read only their own school's events
--   * nobody except the table owner can UPDATE or DELETE those rows
--   * the owner console reads cross-school data with the server secret key
--     after ADMIN_EMAILS / is_platform_admin is checked in application code
--   * plan and account_status on schools can be changed only by the server

alter table public.schools
  add column if not exists plan text not null default 'pilot',
  add column if not exists account_status text not null default 'pilot';

alter table public.schools
  drop constraint if exists schools_plan_check,
  drop constraint if exists schools_account_status_check;

alter table public.schools
  add constraint schools_plan_check check (plan in ('pilot', 'term', 'annual')),
  add constraint schools_account_status_check check (account_status in ('active', 'pilot', 'inactive'));

comment on column public.schools.plan is
  'Commercial plan for this school. School logins cannot change it.';
comment on column public.schools.account_status is
  'active, pilot, or inactive. School logins cannot change it.';

create or replace function private.freeze_school_plan()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role') then
    if tg_op = 'INSERT' then
      new.plan := 'pilot';
      new.account_status := 'pilot';
    else
      new.plan := old.plan;
      new.account_status := old.account_status;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.freeze_school_plan() from public, anon, authenticated;

drop trigger if exists schools_freeze_plan on public.schools;
create trigger schools_freeze_plan
  before insert or update on public.schools
  for each row execute function private.freeze_school_plan();

create table if not exists public.platform_events (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default pg_catalog.now(),
  event_type text not null,
  actor_user_id uuid,
  actor_email text not null default '',
  school_id uuid references public.schools (id) on delete set null,
  school_name text not null default '',
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  source text not null default 'app',
  dedupe_key text,
  constraint platform_events_type check (
    event_type in (
      'sign_in',
      'sign_up',
      'school_created',
      'payment_recorded',
      'payment_voided',
      'student_archived',
      'momo_import',
      'reminder_sent',
      'settings_changed',
      'owner_viewed_school',
      'portal_link_created',
      'portal_link_revoked'
    )
  ),
  constraint platform_events_source check (source in ('app', 'trigger', 'backfill')),
  constraint platform_events_summary_len check (char_length(btrim(summary)) between 1 and 500),
  constraint platform_events_email_len check (char_length(actor_email) <= 320),
  constraint platform_events_school_name_len check (char_length(school_name) <= 160),
  constraint platform_events_dedupe unique (dedupe_key)
);

comment on table public.platform_events is
  'Append-only platform activity. No UPDATE or DELETE grants.';

create index if not exists platform_events_occurred_idx
  on public.platform_events (occurred_at desc);
create index if not exists platform_events_type_occurred_idx
  on public.platform_events (event_type, occurred_at desc);
create index if not exists platform_events_school_occurred_idx
  on public.platform_events (school_id, occurred_at desc);

create table if not exists public.app_errors (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default pg_catalog.now(),
  source text not null default 'server',
  path text not null default '',
  message text not null,
  digest text not null default '',
  constraint app_errors_source_len check (char_length(btrim(source)) between 1 and 40),
  constraint app_errors_path_len check (char_length(path) <= 240),
  constraint app_errors_message_len check (char_length(btrim(message)) between 1 and 500),
  constraint app_errors_digest_len check (char_length(digest) <= 80)
);

comment on table public.app_errors is
  'Recent server errors for the owner console. Messages are truncated and must not contain secrets.';

create index if not exists app_errors_occurred_idx
  on public.app_errors (occurred_at desc);

create or replace function private.reject_append_only_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'This table is append-only';
end;
$$;

revoke all on function private.reject_append_only_mutation() from public, anon, authenticated;

drop trigger if exists platform_events_append_only on public.platform_events;
create trigger platform_events_append_only
  before update or delete on public.platform_events
  for each row execute function private.reject_append_only_mutation();

drop trigger if exists app_errors_append_only on public.app_errors;
create trigger app_errors_append_only
  before update or delete on public.app_errors
  for each row execute function private.reject_append_only_mutation();

create or replace function private.insert_platform_event(
  p_event_type text,
  p_actor_user_id uuid,
  p_actor_email text,
  p_school_id uuid,
  p_school_name text,
  p_summary text,
  p_metadata jsonb,
  p_source text,
  p_occurred_at timestamptz,
  p_dedupe_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.platform_events (
    occurred_at,
    event_type,
    actor_user_id,
    actor_email,
    school_id,
    school_name,
    summary,
    metadata,
    source,
    dedupe_key
  ) values (
    coalesce(p_occurred_at, pg_catalog.now()),
    p_event_type,
    p_actor_user_id,
    left(coalesce(p_actor_email, ''), 320),
    p_school_id,
    left(coalesce(p_school_name, ''), 160),
    left(btrim(coalesce(p_summary, '')), 500),
    coalesce(p_metadata, '{}'::jsonb),
    coalesce(p_source, 'trigger'),
    p_dedupe_key
  )
  on conflict (dedupe_key) do nothing;
end;
$$;

revoke all on function private.insert_platform_event(text, uuid, text, uuid, text, text, jsonb, text, timestamptz, text)
  from public, anon, authenticated;

create or replace function private.school_label(p_school_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.name from public.schools s where s.id = p_school_id), '');
$$;

revoke all on function private.school_label(uuid) from public, anon, authenticated;

create or replace function private.log_school_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.insert_platform_event(
    'school_created',
    new.user_id,
    coalesce(new.email, ''),
    new.id,
    new.name,
    new.name || ' was registered.',
    jsonb_build_object('term', new.term, 'academic_year', new.academic_year),
    'trigger',
    new.created_at,
    'school_created:' || new.id::text
  );
  return new;
end;
$$;

create or replace function private.log_settings_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.name is not distinct from old.name
    and new.admin_name is not distinct from old.admin_name
    and new.phone is not distinct from old.phone
    and new.email is not distinct from old.email
    and new.address is not distinct from old.address
    and new.motto is not distinct from old.motto
    and new.term is not distinct from old.term
    and new.academic_year is not distinct from old.academic_year
    and new.feeding_fee is not distinct from old.feeding_fee
    and new.class_fees is not distinct from old.class_fees
    and new.tpl_payment is not distinct from old.tpl_payment
    and new.tpl_reminder is not distinct from old.tpl_reminder
    and new.momo_number is not distinct from old.momo_number
    and new.momo_merchant_name is not distinct from old.momo_merchant_name then
    return new;
  end if;

  perform private.insert_platform_event(
    'settings_changed',
    new.user_id,
    coalesce(new.email, ''),
    new.id,
    new.name,
    new.name || ' updated school settings.',
    jsonb_build_object('term', new.term, 'academic_year', new.academic_year),
    'trigger',
    pg_catalog.now(),
    null
  );
  return new;
end;
$$;

create or replace function private.log_payment_recorded()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  label := private.school_label(new.school_id);
  perform private.insert_platform_event(
    'payment_recorded',
    new.user_id,
    '',
    new.school_id,
    label,
    'Payment of GHS ' || trim(to_char(new.amount, '999999990.00')) || ' recorded at ' || coalesce(nullif(label, ''), 'a school') || '.',
    jsonb_build_object(
      'payment_id', new.id,
      'amount', new.amount,
      'method', new.method,
      'term', new.term,
      'academic_year', new.academic_year
    ),
    'trigger',
    new.created_at,
    'payment_recorded:' || new.id
  );
  return new;
end;
$$;

create or replace function private.log_payment_voided()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  if new.status is distinct from 'void' or old.status = 'void' then
    return new;
  end if;
  label := private.school_label(new.school_id);
  perform private.insert_platform_event(
    'payment_voided',
    new.voided_by,
    '',
    new.school_id,
    label,
    'Payment of GHS ' || trim(to_char(new.amount, '999999990.00')) || ' voided at ' || coalesce(nullif(label, ''), 'a school') || ': ' || coalesce(new.void_reason, ''),
    jsonb_build_object(
      'payment_id', new.id,
      'amount', new.amount,
      'reason', new.void_reason
    ),
    'trigger',
    coalesce(new.voided_at, pg_catalog.now()),
    'payment_voided:' || new.id
  );
  return new;
end;
$$;

create or replace function private.log_student_archived()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  if new.archived_at is null or old.archived_at is not null then
    return new;
  end if;
  label := private.school_label(new.school_id);
  perform private.insert_platform_event(
    'student_archived',
    new.archived_by,
    '',
    new.school_id,
    label,
    'A student was archived at ' || coalesce(nullif(label, ''), 'a school') || '.',
    jsonb_build_object('student_id', new.id, 'class_name', new.class_name),
    'trigger',
    new.archived_at,
    'student_archived:' || new.id || ':' || new.archived_at::text
  );
  return new;
end;
$$;

create or replace function private.log_momo_import()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  label := private.school_label(new.school_id);
  perform private.insert_platform_event(
    'momo_import',
    new.user_id,
    '',
    new.school_id,
    label,
    coalesce(nullif(label, ''), 'A school') || ' imported a MoMo statement (' || new.file_name || ').',
    jsonb_build_object(
      'import_id', new.id,
      'provider', new.provider,
      'posted_count', new.posted_count,
      'row_count', new.row_count
    ),
    'trigger',
    new.created_at,
    'momo_import:' || new.id::text
  );
  return new;
end;
$$;

create or replace function private.log_reminder_sent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  if new.message_type is distinct from 'reminder' and new.message_type is distinct from 'sms' then
    return new;
  end if;
  label := private.school_label(new.school_id);
  perform private.insert_platform_event(
    'reminder_sent',
    new.user_id,
    '',
    new.school_id,
    label,
    'A ' || new.channel || ' reminder was logged at ' || coalesce(nullif(label, ''), 'a school') || '.',
    jsonb_build_object('channel', new.channel, 'status', new.status, 'message_type', new.message_type),
    'trigger',
    new.created_at,
    'reminder_sent:' || new.id::text
  );
  return new;
end;
$$;

create or replace function private.log_portal_link_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  label := private.school_label(new.school_id);
  perform private.insert_platform_event(
    'portal_link_created',
    new.user_id,
    '',
    new.school_id,
    label,
    coalesce(nullif(label, ''), 'A school') || ' created a parent fee link.',
    jsonb_build_object('link_id', new.id, 'student_id', new.student_id),
    'trigger',
    new.created_at,
    'portal_link_created:' || new.id::text
  );
  return new;
end;
$$;

create or replace function private.log_portal_link_revoked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  if new.revoked_at is null or old.revoked_at is not null then
    return new;
  end if;
  label := private.school_label(new.school_id);
  perform private.insert_platform_event(
    'portal_link_revoked',
    new.user_id,
    '',
    new.school_id,
    label,
    coalesce(nullif(label, ''), 'A school') || ' revoked a parent fee link.',
    jsonb_build_object('link_id', new.id, 'student_id', new.student_id),
    'trigger',
    new.revoked_at,
    'portal_link_revoked:' || new.id::text
  );
  return new;
end;
$$;

create or replace function private.log_sign_up()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.insert_platform_event(
    'sign_up',
    new.id,
    coalesce(new.email, ''),
    null,
    '',
    'A new account signed up.',
    '{}'::jsonb,
    'trigger',
    pg_catalog.now(),
    'sign_up:' || new.id::text
  );
  return new;
end;
$$;

revoke all on function private.log_school_created() from public, anon, authenticated;
revoke all on function private.log_settings_changed() from public, anon, authenticated;
revoke all on function private.log_payment_recorded() from public, anon, authenticated;
revoke all on function private.log_payment_voided() from public, anon, authenticated;
revoke all on function private.log_student_archived() from public, anon, authenticated;
revoke all on function private.log_momo_import() from public, anon, authenticated;
revoke all on function private.log_reminder_sent() from public, anon, authenticated;
revoke all on function private.log_portal_link_created() from public, anon, authenticated;
revoke all on function private.log_portal_link_revoked() from public, anon, authenticated;
revoke all on function private.log_sign_up() from public, anon, authenticated;

-- Backfill from existing rows before live triggers are attached, so a later
-- insert is not written twice. Sign-in cannot be derived from current tables.
insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  coalesce(p.created_at, s.created_at, pg_catalog.now()),
  'sign_up',
  u.id,
  coalesce(u.email, ''),
  s.id,
  coalesce(s.name, ''),
  'A new account signed up.',
  '{}'::jsonb,
  'backfill',
  'sign_up:' || u.id::text
from auth.users u
left join public.profiles p on p.id = u.id
left join public.schools s on s.user_id = u.id
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  s.created_at,
  'school_created',
  s.user_id,
  coalesce(s.email, ''),
  s.id,
  s.name,
  s.name || ' was registered.',
  jsonb_build_object('term', s.term, 'academic_year', s.academic_year),
  'backfill',
  'school_created:' || s.id::text
from public.schools s
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  p.created_at,
  'payment_recorded',
  p.user_id,
  '',
  p.school_id,
  coalesce(s.name, ''),
  'Payment of GHS ' || trim(to_char(p.amount, '999999990.00')) || ' recorded at ' || coalesce(s.name, 'a school') || '.',
  jsonb_build_object('payment_id', p.id, 'amount', p.amount, 'method', p.method, 'term', p.term, 'academic_year', p.academic_year),
  'backfill',
  'payment_recorded:' || p.id
from public.payments p
left join public.schools s on s.id = p.school_id
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  coalesce(p.voided_at, p.created_at),
  'payment_voided',
  p.voided_by,
  '',
  p.school_id,
  coalesce(s.name, ''),
  'Payment of GHS ' || trim(to_char(p.amount, '999999990.00')) || ' voided at ' || coalesce(s.name, 'a school') || ': ' || coalesce(p.void_reason, ''),
  jsonb_build_object('payment_id', p.id, 'amount', p.amount, 'reason', p.void_reason),
  'backfill',
  'payment_voided:' || p.id
from public.payments p
left join public.schools s on s.id = p.school_id
where p.status = 'void'
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  st.archived_at,
  'student_archived',
  st.archived_by,
  '',
  st.school_id,
  coalesce(s.name, ''),
  'A student was archived at ' || coalesce(s.name, 'a school') || '.',
  jsonb_build_object('student_id', st.id, 'class_name', st.class_name),
  'backfill',
  'student_archived:' || st.id || ':' || st.archived_at::text
from public.students st
left join public.schools s on s.id = st.school_id
where st.archived_at is not null
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  i.created_at,
  'momo_import',
  i.user_id,
  '',
  i.school_id,
  coalesce(s.name, ''),
  coalesce(s.name, 'A school') || ' imported a MoMo statement (' || i.file_name || ').',
  jsonb_build_object('import_id', i.id, 'provider', i.provider, 'posted_count', i.posted_count, 'row_count', i.row_count),
  'backfill',
  'momo_import:' || i.id::text
from public.statement_imports i
left join public.schools s on s.id = i.school_id
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  m.created_at,
  'reminder_sent',
  m.user_id,
  '',
  m.school_id,
  coalesce(s.name, ''),
  'A ' || m.channel || ' reminder was logged at ' || coalesce(s.name, 'a school') || '.',
  jsonb_build_object('channel', m.channel, 'status', m.status, 'message_type', m.message_type),
  'backfill',
  'reminder_sent:' || m.id::text
from public.message_log m
left join public.schools s on s.id = m.school_id
where m.message_type in ('reminder', 'sms')
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  l.created_at,
  'portal_link_created',
  l.user_id,
  '',
  l.school_id,
  coalesce(s.name, ''),
  coalesce(s.name, 'A school') || ' created a parent fee link.',
  jsonb_build_object('link_id', l.id, 'student_id', l.student_id),
  'backfill',
  'portal_link_created:' || l.id::text
from public.parent_portal_links l
left join public.schools s on s.id = l.school_id
on conflict (dedupe_key) do nothing;

insert into public.platform_events (
  occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source, dedupe_key
)
select
  l.revoked_at,
  'portal_link_revoked',
  l.user_id,
  '',
  l.school_id,
  coalesce(s.name, ''),
  coalesce(s.name, 'A school') || ' revoked a parent fee link.',
  jsonb_build_object('link_id', l.id, 'student_id', l.student_id),
  'backfill',
  'portal_link_revoked:' || l.id::text
from public.parent_portal_links l
left join public.schools s on s.id = l.school_id
where l.revoked_at is not null
on conflict (dedupe_key) do nothing;

drop trigger if exists schools_log_created on public.schools;
create trigger schools_log_created
  after insert on public.schools
  for each row execute function private.log_school_created();

drop trigger if exists schools_log_settings on public.schools;
create trigger schools_log_settings
  after update on public.schools
  for each row execute function private.log_settings_changed();

drop trigger if exists payments_log_recorded on public.payments;
create trigger payments_log_recorded
  after insert on public.payments
  for each row execute function private.log_payment_recorded();

drop trigger if exists payments_log_voided on public.payments;
create trigger payments_log_voided
  after update on public.payments
  for each row execute function private.log_payment_voided();

drop trigger if exists students_log_archived on public.students;
create trigger students_log_archived
  after update on public.students
  for each row execute function private.log_student_archived();

drop trigger if exists statement_imports_log on public.statement_imports;
create trigger statement_imports_log
  after insert on public.statement_imports
  for each row execute function private.log_momo_import();

drop trigger if exists message_log_reminders on public.message_log;
create trigger message_log_reminders
  after insert on public.message_log
  for each row execute function private.log_reminder_sent();

drop trigger if exists parent_portal_links_log_created on public.parent_portal_links;
create trigger parent_portal_links_log_created
  after insert on public.parent_portal_links
  for each row execute function private.log_portal_link_created();

drop trigger if exists parent_portal_links_log_revoked on public.parent_portal_links;
create trigger parent_portal_links_log_revoked
  after update on public.parent_portal_links
  for each row execute function private.log_portal_link_revoked();

drop trigger if exists on_auth_user_signed_up on auth.users;
create trigger on_auth_user_signed_up
  after insert on auth.users
  for each row execute function private.log_sign_up();

alter table public.platform_events enable row level security;
alter table public.app_errors enable row level security;
alter table public.platform_events force row level security;
alter table public.app_errors force row level security;

revoke all on table public.platform_events from anon, authenticated, public;
revoke all on table public.app_errors from anon, authenticated, public;

grant select on table public.platform_events to authenticated;
grant select, insert on table public.platform_events to service_role;
grant select, insert on table public.app_errors to service_role;

create policy platform_events_select_own on public.platform_events
  for select to authenticated
  using (
    school_id is not null
    and exists (
      select 1 from public.schools s
      where s.id = platform_events.school_id and s.user_id = (select auth.uid())
    )
  );
