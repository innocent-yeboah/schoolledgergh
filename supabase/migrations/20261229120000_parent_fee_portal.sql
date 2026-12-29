-- Parent fee portal links, school MoMo pay-in details, and a narrowly scoped lookup.
--
-- Apply after 20261229100000_momo_statement_imports.sql.
-- This file does not drop tables and does not delete payment rows.
--
-- Parents open a private link. Only a SHA-256 hash of the token is stored.
-- The lookup function returns one student's current-term fee position.
-- Voided payments, parent phone numbers, and other students are left out.
-- anon still has no table grants. The function is executable only by the server role.

alter table public.schools
  add column momo_number text not null default '',
  add column momo_merchant_name text not null default '';

alter table public.schools
  add constraint schools_momo_number_len check (char_length(momo_number) <= 32),
  add constraint schools_momo_merchant_len check (char_length(momo_merchant_name) <= 160);

comment on column public.schools.momo_number is
  'School Mobile Money number shown to parents when Paystack is not configured.';
comment on column public.schools.momo_merchant_name is
  'Merchant or account name that belongs with the school MoMo number.';

alter table public.students
  add column portal_pay_ref text;

update public.students
set portal_pay_ref = 'SLP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
where portal_pay_ref is null or btrim(portal_pay_ref) = '';

alter table public.students
  alter column portal_pay_ref set not null;

alter table public.students
  add constraint students_portal_pay_ref_shape check (portal_pay_ref ~ '^SLP-[A-Z0-9]{8,16}$');

create unique index students_school_portal_pay_ref_idx
  on public.students (school_id, portal_pay_ref);

comment on column public.students.portal_pay_ref is
  'Reference a parent includes on a MoMo transfer so the bursar can match the statement.';

create table public.parent_portal_links (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  student_id text not null references public.students (id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  constraint parent_portal_links_token_hash_unique unique (token_hash),
  constraint parent_portal_links_token_hash_shape check (token_hash ~ '^[a-f0-9]{64}$')
);

comment on table public.parent_portal_links is
  'Hashed parent-portal tokens. The raw token is shown once and is never stored.';

create unique index parent_portal_links_one_active_idx
  on public.parent_portal_links (student_id)
  where revoked_at is null;

create index parent_portal_links_school_idx
  on public.parent_portal_links (school_id, student_id);

create or replace function private.stamp_portal_pay_ref()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.portal_pay_ref is null or btrim(new.portal_pay_ref) = '' then
    new.portal_pay_ref := 'SLP-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 10));
  else
    new.portal_pay_ref := upper(btrim(new.portal_pay_ref));
  end if;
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
  owner uuid;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    if new.user_id is null or new.school_id is null then
      raise exception 'school_id and user_id are required';
    end if;
  else
    if auth.uid() is null then
      raise exception 'Sign in required to create a parent link';
    end if;
    new.user_id := auth.uid();
    select s.id
      into school
    from public.schools s
    where s.user_id = auth.uid();
    if school is null then
      raise exception 'Create your school before creating a parent link';
    end if;
    new.school_id := school;
  end if;

  select st.user_id
    into owner
  from public.students st
  where st.id = new.student_id
    and st.school_id = new.school_id;

  if owner is null or owner is distinct from new.user_id then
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

create or replace function private.guard_parent_portal_revoke()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.school_id is distinct from old.school_id
    or new.user_id is distinct from old.user_id
    or new.student_id is distinct from old.student_id
    or new.token_hash is distinct from old.token_hash
    or new.created_at is distinct from old.created_at
    or new.expires_at is distinct from old.expires_at then
    raise exception 'A parent link can only be revoked';
  end if;

  if current_user in ('postgres', 'supabase_admin', 'service_role')
    and new.revoked_at is not distinct from old.revoked_at then
    return new;
  end if;

  if old.revoked_at is not null then
    raise exception 'This parent link is already revoked';
  end if;

  if new.revoked_at is null then
    raise exception 'A parent link can only be revoked';
  end if;

  new.revoked_at := pg_catalog.now();
  new.last_used_at := old.last_used_at;
  return new;
end;
$$;

revoke all on function private.stamp_portal_pay_ref() from public, anon, authenticated;
revoke all on function private.stamp_parent_portal_link() from public, anon, authenticated;
revoke all on function private.guard_parent_portal_revoke() from public, anon, authenticated;

create trigger students_stamp_portal_pay_ref
  before insert or update of portal_pay_ref on public.students
  for each row execute function private.stamp_portal_pay_ref();

create trigger parent_portal_links_stamp
  before insert on public.parent_portal_links
  for each row execute function private.stamp_parent_portal_link();

create trigger parent_portal_links_guard_revoke
  before update on public.parent_portal_links
  for each row execute function private.guard_parent_portal_revoke();

alter table public.parent_portal_links enable row level security;
alter table public.parent_portal_links force row level security;

revoke all on table public.parent_portal_links from anon, authenticated;
grant select, insert on table public.parent_portal_links to authenticated;
grant update (revoked_at) on table public.parent_portal_links to authenticated;
grant all on table public.parent_portal_links to service_role;

create policy parent_portal_links_select_own on public.parent_portal_links
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.schools s
      where s.id = parent_portal_links.school_id and s.user_id = (select auth.uid())
    )
  );

create policy parent_portal_links_insert_own on public.parent_portal_links
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and revoked_at is null
    and exists (
      select 1
      from public.students st
      where st.id = student_id
        and st.school_id = school_id
        and st.user_id = (select auth.uid())
    )
  );

create policy parent_portal_links_revoke_own on public.parent_portal_links
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and revoked_at is null
    and exists (
      select 1 from public.schools s
      where s.id = parent_portal_links.school_id and s.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and revoked_at is not null
    and exists (
      select 1 from public.schools s
      where s.id = school_id and s.user_id = (select auth.uid())
    )
  );

create or replace function private.parent_portal_snapshot(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.parent_portal_links%rowtype;
  student public.students%rowtype;
  school public.schools%rowtype;
  paid numeric(12, 2);
  balance numeric(12, 2);
  fee_status text;
  current_payments jsonb;
  earlier_payments jsonb;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select *
    into link
  from public.parent_portal_links l
  where l.token_hash = p_token_hash;

  if link.id is null then
    return null;
  end if;

  if link.revoked_at is not null then
    return null;
  end if;

  if link.expires_at is not null and link.expires_at <= pg_catalog.now() then
    return null;
  end if;

  select *
    into student
  from public.students s
  where s.id = link.student_id
    and s.school_id = link.school_id;

  if student.id is null or student.archived_at is not null then
    return null;
  end if;

  select *
    into school
  from public.schools sch
  where sch.id = link.school_id;

  if school.id is null then
    return null;
  end if;

  select coalesce(sum(p.amount), 0)
    into paid
  from public.payments p
  where p.student_id = student.id
    and p.school_id = school.id
    and p.status = 'recorded'
    and p.term = school.term
    and p.academic_year = school.academic_year;

  balance := student.term_fee - paid;
  fee_status := case
    when paid <= 0 then 'owing'
    when paid + 0.001 < student.term_fee then 'partial'
    else 'paid'
  end;

  select coalesce(jsonb_agg(row_to_json(item)::jsonb order by item.paid_on desc, item.created_at desc), '[]'::jsonb)
    into current_payments
  from (
    select
      p.id,
      ('SLR-' || p.id) as receipt_no,
      p.amount,
      p.method,
      p.paid_on,
      p.txn_id,
      p.term,
      p.academic_year,
      p.created_at
    from public.payments p
    where p.student_id = student.id
      and p.school_id = school.id
      and p.status = 'recorded'
      and p.term = school.term
      and p.academic_year = school.academic_year
  ) item;

  select coalesce(jsonb_agg(row_to_json(item)::jsonb order by item.academic_year desc, item.term desc, item.paid_on desc), '[]'::jsonb)
    into earlier_payments
  from (
    select
      p.id,
      ('SLR-' || p.id) as receipt_no,
      p.amount,
      p.method,
      p.paid_on,
      p.txn_id,
      p.term,
      p.academic_year,
      p.created_at
    from public.payments p
    where p.student_id = student.id
      and p.school_id = school.id
      and p.status = 'recorded'
      and (p.term is distinct from school.term or p.academic_year is distinct from school.academic_year)
  ) item;

  update public.parent_portal_links
    set last_used_at = pg_catalog.now()
  where id = link.id;

  return jsonb_build_object(
    'schoolName', school.name,
    'schoolMotto', school.motto,
    'schoolPhone', school.phone,
    'studentName', btrim(student.first_name || ' ' || student.last_name),
    'className', student.class_name,
    'term', school.term,
    'academicYear', school.academic_year,
    'termFee', student.term_fee,
    'amountPaid', paid,
    'balance', balance,
    'status', fee_status,
    'payRef', student.portal_pay_ref,
    'momoNumber', school.momo_number,
    'momoMerchantName', school.momo_merchant_name,
    'payments', current_payments,
    'earlierPayments', earlier_payments
  );
end;
$$;

revoke all on function private.parent_portal_snapshot(text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.parent_portal_snapshot(text) to service_role;

comment on function private.parent_portal_snapshot(text) is
  'Returns one student portal snapshot for a hashed token. Voided payments and parent contacts are omitted.';

create or replace function public.parent_portal_snapshot(p_token_hash text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.parent_portal_snapshot(p_token_hash);
$$;

revoke all on function public.parent_portal_snapshot(text) from public, anon, authenticated;
grant execute on function public.parent_portal_snapshot(text) to service_role;

comment on function public.parent_portal_snapshot(text) is
  'Server-only wrapper. anon and authenticated cannot execute this function.';

