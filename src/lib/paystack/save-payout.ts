import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listGhanaSettlementBanks, resolveGhanaAccount } from "@/lib/paystack/banks";
import { loadSchoolPayout } from "@/lib/paystack/load-payout";
import {
  ONLINE_PAYMENTS_NOT_CONFIGURED,
  PAYSTACK_SUBACCOUNT_SHARE,
  isGhanaAccountNumber,
  maskAccountNumber,
  normalizeAccountNumber,
  type SchoolPayout,
} from "@/lib/paystack/payout";
import { createOrUpdateSchoolSubaccount } from "@/lib/paystack/subaccount";
import { paystackMode, readPaystackEnv, type PaystackEnv } from "@/lib/paystack/adapter";
import { logPlatformEvent } from "@/lib/events/log";
import { recordAppError } from "@/lib/events/errors";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function payoutSetupState(input: {
  supabase: SupabaseClient;
  schoolId: string;
  env?: PaystackEnv;
}): Promise<{ configured: boolean; mode: string; payout: SchoolPayout; message: string | null }> {
  const env = input.env ?? readPaystackEnv();
  const mode = paystackMode(env);
  const payout = await loadSchoolPayout(input.supabase, input.schoolId);
  const configured = mode === "test" || mode === "live";
  return {
    configured,
    mode,
    payout,
    message: configured ? null : ONLINE_PAYMENTS_NOT_CONFIGURED,
  };
}

export async function resolveSchoolAccount(input: {
  bankCode: string;
  accountNumber: string;
  env?: PaystackEnv;
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; accountName: string; accountNumberMasked: string } | { ok: false; error: string }> {
  const accountNumber = normalizeAccountNumber(input.accountNumber);
  const bankCode = input.bankCode.trim();
  if (!bankCode) return { ok: false, error: "Choose the settlement bank." };
  if (!isGhanaAccountNumber(accountNumber)) return { ok: false, error: "Enter a Ghana bank account number." };
  const banks = await listGhanaSettlementBanks(input.env ?? readPaystackEnv(), input.fetchImpl);
  if (!banks.ok) return banks;
  if (!banks.banks.some((bank) => bank.code === bankCode)) {
    return { ok: false, error: "Choose a Ghana bank from the Paystack list. Mobile Money settlement is not offered." };
  }
  const resolved = await resolveGhanaAccount({
    accountNumber,
    bankCode,
    env: input.env,
    fetchImpl: input.fetchImpl,
  });
  if (!resolved.ok) return resolved;
  return { ok: true, accountName: resolved.accountName, accountNumberMasked: maskAccountNumber(accountNumber) };
}

export async function saveSchoolPayout(input: {
  service: SupabaseClient;
  schoolId: string;
  schoolName: string;
  schoolEmail: string;
  schoolPhone: string;
  actorUserId: string;
  actorEmail: string;
  bankCode: string;
  accountNumber: string;
  confirmed: boolean;
  env?: PaystackEnv;
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; payout: SchoolPayout } | { ok: false; error: string; payout?: SchoolPayout }> {
  if (!input.confirmed) {
    return { ok: false, error: "Tick the confirmation that this account belongs to the school." };
  }
  const resolved = await resolveSchoolAccount({
    bankCode: input.bankCode,
    accountNumber: input.accountNumber,
    env: input.env,
    fetchImpl: input.fetchImpl,
  });
  if (!resolved.ok) {
    await markPayoutError(input.service, input.schoolId, resolved.error);
    return resolved;
  }

  const existing = await loadSchoolPayout(input.service, input.schoolId);
  const banks = await listGhanaSettlementBanks(input.env ?? readPaystackEnv(), input.fetchImpl);
  const bankName = banks.ok ? (banks.banks.find((bank) => bank.code === input.bankCode.trim())?.name ?? "") : "";
  const saved = await createOrUpdateSchoolSubaccount({
    businessName: input.schoolName,
    bankCode: input.bankCode.trim(),
    accountNumber: normalizeAccountNumber(input.accountNumber),
    existingCode: existing.subaccountCode,
    contactEmail: input.schoolEmail,
    contactName: input.schoolName,
    contactPhone: input.schoolPhone,
    env: input.env,
    fetchImpl: input.fetchImpl,
  });
  if (!saved.ok) {
    await markPayoutError(input.service, input.schoolId, saved.error);
    await recordAppError({ source: "school-payout", path: "/api/payouts", message: saved.error });
    return { ok: false, error: saved.error, payout: await loadSchoolPayout(input.service, input.schoolId) };
  }

  const now = new Date().toISOString();
  const upserted = await input.service.from("school_payouts").upsert({
    school_id: input.schoolId,
    subaccount_code: saved.subaccount.subaccountCode,
    bank_code: input.bankCode.trim(),
    bank_name: saved.subaccount.settlementBank || bankName,
    account_number_masked: maskAccountNumber(input.accountNumber),
    account_name: saved.subaccount.accountName || resolved.accountName,
    status: "verified",
    percentage_charge: PAYSTACK_SUBACCOUNT_SHARE,
    paystack_verified: saved.subaccount.paystackVerified,
    last_error: "",
    confirmed_at: now,
    verified_at: now,
    updated_at: now,
  });
  if (upserted.error) {
    await recordAppError({ source: "school-payout", path: "/api/payouts", message: upserted.error.message });
    return { ok: false, error: upserted.error.message };
  }

  await logPlatformEvent({
    eventType: "settings_changed",
    actorUserId: input.actorUserId,
    actorEmail: input.actorEmail,
    schoolId: input.schoolId,
    schoolName: input.schoolName,
    summary: `${input.schoolName} confirmed a Paystack payout account.`,
    metadata: {
      bank_code: input.bankCode.trim(),
      account_number_masked: maskAccountNumber(input.accountNumber),
      subaccount_code: saved.subaccount.subaccountCode,
    },
  });

  return { ok: true, payout: await loadSchoolPayout(input.service, input.schoolId) };
}

async function markPayoutError(service: SupabaseClient, schoolId: string, error: string): Promise<void> {
  const existing = await loadSchoolPayout(service, schoolId);
  await service.from("school_payouts").upsert({
    school_id: schoolId,
    subaccount_code: existing.subaccountCode,
    bank_code: existing.bankCode,
    bank_name: existing.bankName,
    account_number_masked: existing.accountNumberMasked,
    account_name: existing.accountName,
    status: existing.status === "verified" ? "verified" : "error",
    percentage_charge: PAYSTACK_SUBACCOUNT_SHARE,
    paystack_verified: existing.paystackVerified,
    last_error: error.slice(0, 500),
    confirmed_at: existing.confirmedAt,
    verified_at: existing.verifiedAt,
    updated_at: new Date().toISOString(),
  });
}
