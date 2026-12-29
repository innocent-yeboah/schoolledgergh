export const PAYSTACK_SUBACCOUNT_SHARE = 0;
export const ONLINE_PAYMENTS_NOT_CONFIGURED = "Online payments not configured.";
export const PAYOUT_NOT_READY =
  "This school has not confirmed a Paystack payout account. Pay by Mobile Money or cash using the school instructions.";

export type PayoutStatus = "not_set" | "verified" | "error";

export type SchoolPayout = {
  schoolId: string;
  subaccountCode: string | null;
  bankCode: string;
  bankName: string;
  accountNumberMasked: string;
  accountName: string;
  status: PayoutStatus;
  percentageCharge: number;
  paystackVerified: boolean;
  lastError: string;
  confirmedAt: string | null;
  verifiedAt: string | null;
  updatedAt: string | null;
};

export type SchoolPayoutRow = {
  school_id: string;
  subaccount_code: string | null;
  bank_code: string | null;
  bank_name: string | null;
  account_number_masked: string | null;
  account_name: string | null;
  status: string | null;
  percentage_charge: number | string | null;
  paystack_verified: boolean | null;
  last_error: string | null;
  confirmed_at: string | null;
  verified_at: string | null;
  updated_at: string | null;
};

export function emptyPayout(schoolId: string): SchoolPayout {
  return {
    schoolId,
    subaccountCode: null,
    bankCode: "",
    bankName: "",
    accountNumberMasked: "",
    accountName: "",
    status: "not_set",
    percentageCharge: PAYSTACK_SUBACCOUNT_SHARE,
    paystackVerified: false,
    lastError: "",
    confirmedAt: null,
    verifiedAt: null,
    updatedAt: null,
  };
}

export function asPayoutStatus(value: string | null | undefined): PayoutStatus {
  return value === "verified" || value === "error" ? value : "not_set";
}

export function mapPayoutRow(row: SchoolPayoutRow | null | undefined, schoolId: string): SchoolPayout {
  if (!row) return emptyPayout(schoolId);
  return {
    schoolId: row.school_id || schoolId,
    subaccountCode: row.subaccount_code,
    bankCode: row.bank_code ?? "",
    bankName: row.bank_name ?? "",
    accountNumberMasked: row.account_number_masked ?? "",
    accountName: row.account_name ?? "",
    status: asPayoutStatus(row.status),
    percentageCharge: Number(row.percentage_charge ?? 0),
    paystackVerified: Boolean(row.paystack_verified),
    lastError: row.last_error ?? "",
    confirmedAt: row.confirmed_at,
    verifiedAt: row.verified_at,
    updatedAt: row.updated_at,
  };
}

export function isVerifiedPayout(payout: Pick<SchoolPayout, "status" | "subaccountCode" | "percentageCharge"> | null | undefined): boolean {
  return Boolean(
    payout &&
      payout.status === "verified" &&
      isSubaccountCode(payout.subaccountCode) &&
      Number(payout.percentageCharge) === PAYSTACK_SUBACCOUNT_SHARE,
  );
}

export function isSubaccountCode(value: string | null | undefined): value is string {
  return typeof value === "string" && /^ACCT_[A-Za-z0-9]+$/.test(value);
}

export function maskAccountNumber(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, "");
  if (digits.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function normalizeAccountNumber(value: string): string {
  return value.replace(/\s+/g, "").trim();
}

export function isGhanaAccountNumber(value: string): boolean {
  return /^[0-9]{6,20}$/.test(normalizeAccountNumber(value));
}

export function payoutStatusLabel(status: PayoutStatus): string {
  if (status === "verified") return "Verified";
  if (status === "error") return "Error";
  return "Not set";
}

export function chargeSubaccountCode(subaccount: unknown): string | null {
  if (typeof subaccount === "string" && isSubaccountCode(subaccount)) return subaccount;
  if (!subaccount || typeof subaccount !== "object") return null;
  const record = subaccount as { subaccount_code?: unknown; code?: unknown };
  if (typeof record.subaccount_code === "string" && isSubaccountCode(record.subaccount_code)) {
    return record.subaccount_code;
  }
  if (typeof record.code === "string" && isSubaccountCode(record.code)) return record.code;
  return null;
}
