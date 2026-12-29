-- MoMo statement import audit.
--
-- Apply after 20261228160000_term_scoped_voids_and_student_archive.sql.
-- This file does not drop tables and does not delete payment rows.
--
-- Each import stores who uploaded the file, when, the file name, and how
-- many incoming rows were matched, posted, skipped, or already recorded.
-- school_id and user_id are stamped from the signed-in school. A client
-- cannot write another school's import by sending a different school_id.

create table public.statement_imports (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  file_name text not null,
  provider text not null default 'unknown',
  row_count integer not null default 0,
  matched_count integer not null default 0,
  posted_count integer not null default 0,
  skipped_count integer not null default 0,
  already_recorded_count integer not null default 0,
  created_at timestamptz not null default pg_catalog.now(),
  constraint statement_imports_file_name_len check (char_length(btrim(file_name)) between 1 and 240),
  constraint statement_imports_provider check (provider in ('mtn', 'telecel', 'airteltigo', 'unknown')),
  constraint statement_imports_counts check (
    row_count >= 0
    and matched_count >= 0
    and posted_count >= 0
    and skipped_count >= 0
    and already_recorded_count >= 0
  )
);

comment on table public.statement_imports is
  'Audit of each Mobile Money statement import. Counts are incoming credit rows only.';

create table public.statement_import_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.statement_imports (id) on delete cascade,
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  txn_id text not null,
  amount numeric(12, 2) not null,
  paid_on date,
  narration text not null default '',
  payer_phone text not null default '',
  student_id text references public.students (id) on delete set null,
  outcome text not null,
  confidence text not null default '',
  reason text not null default '',
  created_at timestamptz not null default pg_catalog.now(),
  constraint statement_import_rows_txn_len check (char_length(btrim(txn_id)) between 1 and 64),
  constraint statement_import_rows_amount_positive check (amount > 0),
  constraint statement_import_rows_outcome check (
    outcome in ('posted', 'skipped', 'already_recorded', 'unmatched')
  ),
  constraint statement_import_rows_narration_len check (char_length(narration) <= 500),
  constraint statement_import_rows_reason_len check (char_length(reason) <= 500)
);

comment on table public.statement_import_rows is
  'Per-row outcome of a statement import. Posted rows correspond to payments recorded from that statement.';

create index statement_imports_school_created_idx
  on public.statement_imports (school_id, created_at desc);

create index statement_import_rows_import_idx
  on public.statement_import_rows (import_id);

create index statement_import_rows_school_txn_idx
  on public.statement_import_rows (school_id, txn_id);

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
    new.user_id := auth.uid();
    select s.id
      into school
    from public.schools s
    where s.user_id = auth.uid();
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

revoke all on function private.stamp_statement_import() from public, anon, authenticated;
revoke all on function private.stamp_statement_import_row() from public, anon, authenticated;

create trigger statement_imports_stamp
  before insert on public.statement_imports
  for each row execute function private.stamp_statement_import();

create trigger statement_import_rows_stamp
  before insert on public.statement_import_rows
  for each row execute function private.stamp_statement_import_row();

alter table public.statement_imports enable row level security;
alter table public.statement_import_rows enable row level security;
alter table public.statement_imports force row level security;
alter table public.statement_import_rows force row level security;

revoke all on table public.statement_imports from anon, authenticated;
revoke all on table public.statement_import_rows from anon, authenticated;

grant select, insert on table public.statement_imports to authenticated;
grant select, insert on table public.statement_import_rows to authenticated;
grant all on table public.statement_imports to service_role;
grant all on table public.statement_import_rows to service_role;

create policy statement_imports_select_own on public.statement_imports
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.schools s
      where s.id = statement_imports.school_id and s.user_id = (select auth.uid())
    )
  );

create policy statement_imports_insert_own on public.statement_imports
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.schools s
      where s.id = school_id and s.user_id = (select auth.uid())
    )
  );

create policy statement_import_rows_select_own on public.statement_import_rows
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.schools s
      where s.id = statement_import_rows.school_id and s.user_id = (select auth.uid())
    )
  );

create policy statement_import_rows_insert_own on public.statement_import_rows
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.schools s
      where s.id = school_id and s.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.statement_imports i
      where i.id = import_id
        and i.school_id = school_id
        and i.user_id = (select auth.uid())
    )
  );
