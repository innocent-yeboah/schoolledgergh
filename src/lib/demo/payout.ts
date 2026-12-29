import { maskAccountNumber, type SchoolPayout } from "@/lib/paystack/payout";

export const DEMO_GHANA_BANKS = [
  { name: "Absa Bank Ghana Ltd", code: "030100" },
  { name: "Ecobank Ghana Limited", code: "130100" },
  { name: "GCB Bank Limited", code: "040100" },
  { name: "Stanbic Bank Ghana Limited", code: "190100" },
];

let demoPayout: SchoolPayout = emptyDemoPayout();

export function readDemoPayout(): SchoolPayout {
  return demoPayout;
}

export function resetDemoPayout(): void {
  demoPayout = emptyDemoPayout();
}

export function resolveDemoAccount(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, "");
  if (digits.endsWith("0000")) return "";
  return "BRIGHT FUTURE ACADEMY";
}

export function confirmDemoPayout(input: { bankCode: string; bankName: string; accountNumber: string; accountName: string }): SchoolPayout {
  const now = new Date().toISOString();
  demoPayout = {
    schoolId: "demo-school",
    subaccountCode: "ACCT_demobrightfuture",
    bankCode: input.bankCode,
    bankName: input.bankName,
    accountNumberMasked: maskAccountNumber(input.accountNumber),
    accountName: input.accountName,
    status: "verified",
    percentageCharge: 0,
    paystackVerified: false,
    lastError: "",
    confirmedAt: now,
    verifiedAt: now,
    updatedAt: now,
  };
  return demoPayout;
}

function emptyDemoPayout(): SchoolPayout {
  return {
    schoolId: "demo-school",
    subaccountCode: null,
    bankCode: "",
    bankName: "",
    accountNumberMasked: "",
    accountName: "",
    status: "not_set",
    percentageCharge: 0,
    paystackVerified: false,
    lastError: "",
    confirmedAt: null,
    verifiedAt: null,
    updatedAt: null,
  };
}
