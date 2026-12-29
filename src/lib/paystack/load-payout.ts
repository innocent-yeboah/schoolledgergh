import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isVerifiedPayout, mapPayoutRow, type SchoolPayout, type SchoolPayoutRow } from "@/lib/paystack/payout";

const PAYOUT_COLUMNS =
  "school_id, subaccount_code, bank_code, bank_name, account_number_masked, account_name, status, percentage_charge, paystack_verified, last_error, confirmed_at, verified_at, updated_at";

export async function loadSchoolPayout(client: SupabaseClient, schoolId: string): Promise<SchoolPayout> {
  const result = await client.from("school_payouts").select(PAYOUT_COLUMNS).eq("school_id", schoolId).maybeSingle();
  if (result.error) throw new Error(result.error.message);
  return mapPayoutRow((result.data as SchoolPayoutRow | null) ?? null, schoolId);
}

export async function verifiedSubaccountForSchool(client: SupabaseClient, schoolId: string): Promise<string | null> {
  const payout = await loadSchoolPayout(client, schoolId);
  return isVerifiedPayout(payout) ? payout.subaccountCode : null;
}
