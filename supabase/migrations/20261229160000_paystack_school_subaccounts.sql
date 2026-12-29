-- Paystack split payouts: one subaccount per school.
--
-- Apply after 20261229150000_staff_roles_and_student_imports.sql.
-- This file does not drop ledger tables, does not delete payment rows, and
-- does not loosen tenant isolation.
--
-- Parent fees must settle to the school's Paystack subaccount. ApexStack's
-- main account is never the destination. percentage_charge is stored as 0 so
-- the school receives the payment (Paystack then charges its fee to the
-- subaccount). Full bank account numbers are not stored; only a mask.
--
-- Safe with currently deployed code:
--   The new table is unused by the live app. payment_links.subaccount_code is
--   nullable, so existing inserts still succeed. The payment_recorded trigger
--   still writes the same event type. Apply this file to production
--   wfzalcdhlvwcgvnadlle BEFORE merging the app change. The new app reads
--   school_payouts and will fail until this file is applied. Do not apply it
--   from this repository run.
--
-- After this migration and before the new app is deployed, the currently
-- live checkout still initializes Paystack without a subaccount. Do not take
-- parent online payments on the old app once schools expect split payouts.

-- ---------------------------------------------------------------------------
-- School payout destination
-- ---------------------------------------------------------------------------

create table public.school_payouts (
  school_id uuid primary key references public.schools (id) on delete cascade,
  subaccount_code text,
  bank_code text not null default '',
  bank_name text not null default '',
  account_number_masked text not null default '',
  account_name text not null default '',
  status text not null default 'not_set',
  percentage_charge numeric(5, 2) not null default 0,
  paystack_verified boolean not null default false,
  last_error text not null default '',
  confirmed_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint school_payouts_status check (status in ('not_set', 'verified', 'error')),
  constraint school_payouts_percentage check (percentage_charge = 0),
  constraint school_payouts_code_shape check (
    subaccount_code is null or subaccount_code ~ '^ACCT_[A-Za-z0-9]+$'
  ),
  constraint school_payouts_bank_code_len check (char_length(bank_code) <= 20),
  constraint school_payouts_bank_name_len check (char_length(bank_name) <= 160),
  constraint school_payouts_mask_len check (char_length(account_number_masked) <= 32),
  constraint school_payouts_account_name_len check (char_length(account_name) <= 160),
  constraint school_payouts_error_len check (char_length(last_error) <= 500),
  constraint school_payouts_verified_ready check (
    status <> 'verified'
    or (
      subaccount_code is not null
      and confirmed_at is not null
      and verified_at is not null
      and percentage_charge = 0
    )
  )
);

comment on table public.school_payouts is
  'Paystack subaccount for one school. Parent fees settle here. The full account number is not stored.';

create unique index school_payouts_subaccount_idx
  on public.school_payouts (subaccount_code)
  where subaccount_code is not null;

alter table public.payment_links
  add column if not exists subaccount_code text;

alter table public.payment_links
  drop constraint if exists payment_links_subaccount_shape;

alter table public.payment_links
  add constraint payment_links_subaccount_shape check (
    subaccount_code is null or subaccount_code ~ '^ACCT_[A-Za-z0-9]+$'
  );

comment on column public.payment_links.subaccount_code is
  'School Paystack subaccount that must receive this checkout. Null only on links created before split payouts.';

-- ---------------------------------------------------------------------------
-- Audit: parent Paystack payments are attributed to the system, not a staff login
-- ---------------------------------------------------------------------------

create or replace function private.log_payment_recorded()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
  actor uuid;
  actor_email text;
  summary text;
begin
  label := private.school_label(new.school_id);
  if new.method in ('Paystack', 'Paystack Mobile Money') then
    actor := null;
    actor_email := 'Paystack webhook';
    summary := 'Parent Paystack payment of GHS ' || trim(to_char(new.amount, '999999990.00'))
      || ' recorded by the system at ' || coalesce(nullif(label, ''), 'a school') || '.';
  else
    actor := new.user_id;
    actor_email := '';
    summary := 'Payment of GHS ' || trim(to_char(new.amount, '999999990.00'))
      || ' recorded at ' || coalesce(nullif(label, ''), 'a school') || '.';
  end if;
  perform private.insert_platform_event(
    'payment_recorded',
    actor,
    actor_email,
    new.school_id,
    label,
    summary,
    jsonb_build_object(
      'payment_id', new.id,
      'amount', new.amount,
      'method', new.method,
      'term', new.term,
      'academic_year', new.academic_year,
      'txn_id', new.txn_id,
      'source', case when new.method in ('Paystack', 'Paystack Mobile Money') then 'parent' else 'staff' end
    ),
    'trigger',
    new.created_at,
    'payment_recorded:' || new.id
  );
  return new;
end;
$$;

revoke all on function private.log_payment_recorded() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.school_payouts enable row level security;
alter table public.school_payouts force row level security;

revoke all on table public.school_payouts from anon, authenticated;
grant select on table public.school_payouts to authenticated;
grant all on table public.school_payouts to service_role;

create policy school_payouts_select_member on public.school_payouts
  for select to authenticated
  using (private.is_school_member(school_id));
