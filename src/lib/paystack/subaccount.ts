import { paystackMode, readPaystackEnv, type PaystackEnv } from "@/lib/paystack/adapter";
import { ONLINE_PAYMENTS_NOT_CONFIGURED, PAYSTACK_SUBACCOUNT_SHARE, isSubaccountCode } from "@/lib/paystack/payout";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type SubaccountResult = {
  subaccountCode: string;
  accountName: string;
  settlementBank: string;
  percentageCharge: number;
  paystackVerified: boolean;
  active: boolean;
};

export async function createOrUpdateSchoolSubaccount(input: {
  businessName: string;
  bankCode: string;
  accountNumber: string;
  existingCode?: string | null;
  contactEmail?: string;
  contactName?: string;
  contactPhone?: string;
  env?: PaystackEnv;
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; subaccount: SubaccountResult } | { ok: false; error: string }> {
  const env = input.env ?? readPaystackEnv();
  const mode = paystackMode(env);
  if (mode === "missing" || mode === "blocked") {
    return { ok: false, error: ONLINE_PAYMENTS_NOT_CONFIGURED };
  }
  const secret = env.PAYSTACK_SECRET_KEY?.trim() ?? "";
  const fetchImpl = input.fetchImpl ?? fetch;
  const payload = {
    business_name: input.businessName.trim(),
    bank_code: input.bankCode.trim(),
    settlement_bank: input.bankCode.trim(),
    account_number: input.accountNumber.trim(),
    percentage_charge: PAYSTACK_SUBACCOUNT_SHARE,
    primary_contact_email: input.contactEmail?.trim() || undefined,
    primary_contact_name: input.contactName?.trim() || undefined,
    primary_contact_phone: input.contactPhone?.trim() || undefined,
    description: "School fee settlement. ApexStack does not keep parent fees.",
  };
  const existing = input.existingCode && isSubaccountCode(input.existingCode) ? input.existingCode : null;
  const url = existing
    ? `https://api.paystack.co/subaccount/${encodeURIComponent(existing)}`
    : "https://api.paystack.co/subaccount";
  try {
    const response = await fetchImpl(url, {
      method: existing ? "PUT" : "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const body = await readJson(response);
    const data = body && typeof body === "object" && "data" in body ? (body as { data?: unknown }).data : null;
    if (!response.ok || boolField(body, "status") === false || !data || typeof data !== "object") {
      return { ok: false, error: textField(body, "message") ?? `Paystack returned ${response.status} while saving the school subaccount.` };
    }
    const record = data as Record<string, unknown>;
    const subaccountCode = typeof record.subaccount_code === "string" ? record.subaccount_code : existing;
    const percentage = Number(record.percentage_charge);
    if (!isSubaccountCode(subaccountCode)) {
      return { ok: false, error: "Paystack did not return a subaccount code." };
    }
    if (!Number.isFinite(percentage) || percentage !== PAYSTACK_SUBACCOUNT_SHARE) {
      return { ok: false, error: "Paystack did not keep the main-account share at 0%. The school payout was not saved." };
    }
    return {
      ok: true,
      subaccount: {
        subaccountCode,
        accountName: typeof record.account_name === "string" ? record.account_name : "",
        settlementBank: typeof record.settlement_bank === "string" ? record.settlement_bank : "",
        percentageCharge: percentage,
        paystackVerified: record.is_verified === true,
        active: record.active !== false,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paystack could not be reached.";
    return { ok: false, error: message };
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function textField(body: unknown, key: string): string | null {
  if (!body || typeof body !== "object" || !(key in body)) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : null;
}

function boolField(body: unknown, key: string): boolean | null {
  if (!body || typeof body !== "object" || !(key in body)) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "boolean" ? value : null;
}
