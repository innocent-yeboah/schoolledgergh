-- Term-scoped payments, payment voids, and student archive.
--
-- Apply after 20261012201035_paystack_payment_links.sql.
-- This file does not drop tables and does not delete payment rows.
-- Existing payments are backfilled with the school's current term and
-- academic year. If any payment cannot be matched to a school, the
-- migration stops and leaves the rows in place.
--
-- Balances and the overpayment check count only recorded payments for the
-- school's current term. Voided payments stay on the ledger for audit.
-- A student who has any payment row cannot be deleted; archive them instead.

alter table public.payments
  add column term text,
  add column academic_year text,
  add column status text not null default 'recorded',
  add column void_reason text,
  add column voided_at timestamptz,
  add column voided_by uuid;

update public.payments p
set
  term = s.term,
  academic_year = s.academic_year
from public.schools s
where p.school_id = s.id
  and (p.term is null or p.academic_year is null);

do $$
begin
  if exists (
    select 1
    from public.payments
    where term is null or academic_year is null
  ) then
    raise exception 'Could not backfill payment term from the school. No payment rows were deleted.';
  end if;
end $$;

alter table public.payments
  alter column term set not null,
  alter column academic_year set not null;

alter table public.payments
  add constraint payments_status check (status in ('recorded', 'void')),
  add constraint payments_term_len check (char_length(btrim(term)) between 1 and 40),
  add constraint payments_year_len check (char_length(btrim(academic_year)) between 1 and 32),
  add constraint payments_void_fields check (
    (
      status = 'recorded'
      and void_reason is null
      and voided_at is null
      and voided_by is null
    )
    or (
      status = 'void'
      and voided_at is not null
      and voided_by is not null
      and char_length(btrim(void_reason)) between 1 and 500
    )
  );

comment on column public.payments.term is
  'Term the payment belongs to. Stamped from the school when the payment is recorded.';
comment on column public.payments.academic_year is
  'Academic year the payment belongs to. Stamped from the school when the payment is recorded.';
comment on column public.payments.status is
  'recorded payments count toward the term balance. void payments stay for audit and do not.';
comment on column public.payments.void_reason is
  'Required when status is void. Explains why the payment was reversed.';
comment on column public.payments.voided_at is
  'Server time the payment was voided.';
comment on column public.payments.voided_by is
  'Auth user id that voided the payment.';

alter table public.students
  add column archived_at timestamptz,
  add column archived_by uuid;

comment on column public.students.archived_at is
  'Set when the student leaves the active roll. The row stays so payment history still counts.';
comment on column public.students.archived_by is
  'Auth user id that archived the student.';

create index payments_school_term_idx
  on public.payments (school_id, academic_year, term, paid_on desc);

create index payments_student_open_term_idx
  on public.payments (student_id, academic_year, term)
  where status = 'recorded';

create index students_school_active_idx
  on public.students (school_id)
  where archived_at is null;

create or replace function private.reject_overpayment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  fee numeric;
  archived timestamptz;
  already numeric;
begin
  if new.student_id is null then
    raise exception 'A payment must belong to a student';
  end if;

  select sch.term, sch.academic_year
    into new.term, new.academic_year
  from public.schools sch
  where sch.id = new.school_id;

  if new.term is null or new.academic_year is null then
    raise exception 'School not found';
  end if;

  if new.status is null then
    new.status := 'recorded';
  end if;

  if new.status is distinct from 'recorded'
    or new.voided_at is not null
    or new.void_reason is not null
    or new.voided_by is not null then
    raise exception 'Record the payment first. Void it afterwards with a reason';
  end if;

  new.status := 'recorded';
  new.void_reason := null;
  new.voided_at := null;
  new.voided_by := null;

  select s.term_fee, s.archived_at
    into fee, archived
  from public.students s
  where s.id = new.student_id;

  if fee is null then
    raise exception 'Student not found';
  end if;

  if archived is not null then
    raise exception 'This student is archived. Restore them before recording a payment';
  end if;

  select coalesce(sum(p.amount), 0)
    into already
  from public.payments p
  where p.student_id = new.student_id
    and p.term = new.term
    and p.academic_year = new.academic_year
    and p.status = 'recorded';

  if already + new.amount > fee + 0.001 then
    raise exception 'Payment exceeds the outstanding balance';
  end if;

  return new;
end;
$$;

create or replace function private.guard_payment_void()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.school_id is distinct from old.school_id
    or new.user_id is distinct from old.user_id
    or new.student_id is distinct from old.student_id
    or new.student_name is distinct from old.student_name
    or new.class_name is distinct from old.class_name
    or new.amount is distinct from old.amount
    or new.method is distinct from old.method
    or new.paid_on is distinct from old.paid_on
    or new.txn_id is distinct from old.txn_id
    or new.notes is distinct from old.notes
    or new.term is distinct from old.term
    or new.academic_year is distinct from old.academic_year
    or new.created_at is distinct from old.created_at then
    raise exception 'Only a void can change a payment, and the original figures stay';
  end if;

  if old.status = 'void' or old.voided_at is not null then
    raise exception 'This payment is already void';
  end if;

  if new.status is distinct from 'void' then
    raise exception 'A payment can only be voided, not edited';
  end if;

  if new.void_reason is null or char_length(btrim(new.void_reason)) = 0 then
    raise exception 'A void reason is required';
  end if;

  if char_length(btrim(new.void_reason)) > 500 then
    raise exception 'Void reason must be 500 characters or fewer';
  end if;

  new.void_reason := btrim(new.void_reason);
  new.status := 'void';
  new.voided_at := pg_catalog.now();

  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    if new.voided_by is null then
      raise exception 'voided_by is required';
    end if;
  else
    new.voided_by := auth.uid();
    if new.voided_by is null then
      raise exception 'Sign in required to void a payment';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.protect_student_payments()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.payments p
    where p.student_id = old.id
  ) then
    raise exception 'This student has payment history. Archive them instead of deleting.';
  end if;
  return old;
end;
$$;

revoke all on function private.guard_payment_void() from public, anon, authenticated;
revoke all on function private.protect_student_payments() from public, anon, authenticated;

create trigger payments_guard_void
  before update on public.payments
  for each row execute function private.guard_payment_void();

create trigger students_protect_payments
  before delete on public.students
  for each row execute function private.protect_student_payments();

do $$
declare
  constraint_name text;
begin
  select con.conname
    into constraint_name
  from pg_constraint con
  join pg_attribute att
    on att.attrelid = con.conrelid
   and att.attnum = any (con.conkey)
  where con.conrelid = 'public.payments'::regclass
    and con.contype = 'f'
    and att.attname = 'student_id'
  limit 1;

  if constraint_name is not null then
    execute format('alter table public.payments drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.payments
  add constraint payments_student_id_fkey
  foreign key (student_id)
  references public.students (id)
  on delete restrict;

create or replace view public.student_fee_status
with (security_invoker = true) as
select
  s.id,
  s.school_id,
  s.user_id,
  s.first_name,
  s.last_name,
  s.class_name,
  s.gender,
  s.parent_name,
  s.parent_phone,
  s.parent_email,
  s.term_fee,
  coalesce(pay.amount_paid, 0)::numeric(12, 2) as amount_paid,
  (s.term_fee - coalesce(pay.amount_paid, 0))::numeric(12, 2) as balance,
  case
    when coalesce(pay.amount_paid, 0) <= 0 then 'owing'
    when coalesce(pay.amount_paid, 0) + 0.001 < s.term_fee then 'partial'
    else 'paid'
  end as fee_status
from public.students s
left join (
  select p.student_id, sum(p.amount) as amount_paid
  from public.payments p
  join public.schools sch on sch.id = p.school_id
  where p.status = 'recorded'
    and p.term = sch.term
    and p.academic_year = sch.academic_year
  group by p.student_id
) pay on pay.student_id = s.id;

comment on view public.student_fee_status is
  'Per-student fee position for the school''s current term. Voided payments are excluded. security_invoker keeps the underlying RLS in force.';

comment on table public.payments is
  'Append-only fee ledger. Current balances are the sum of recorded payments for the school''s current term. Voids stay on the row.';

grant update (status, void_reason, voided_at, voided_by) on table public.payments to authenticated;

create policy payments_void_own on public.payments
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and status = 'recorded'
    and exists (
      select 1 from public.schools s
      where s.id = payments.school_id and s.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and status = 'void'
    and voided_by = (select auth.uid())
    and voided_at is not null
    and char_length(btrim(void_reason)) between 1 and 500
    and exists (
      select 1 from public.schools s
      where s.id = school_id and s.user_id = (select auth.uid())
    )
  );
