import { maskAccountNumber, type SchoolPayout } from "@/lib/paystack/payout";

const KEY = "slgh.demo.payout.v1";

export const DEMO_GHANA_BANKS = [
  { name: "Absa Bank Ghana Ltd", code: "030100" },
  { name: "Ecobank Ghana Limited", code: "130100" },
  { name: "GCB Bank Limited", code: "040100" },
  { name: "Stanbic Bank Ghana Limited", code: "190100" },
];

export function readDemoPayout(): SchoolPayout {
  if (typeof window === "undefined") return emptyDemoPayout();
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "null") as SchoolPayout | null;
    return parsed && parsed.schoolId === "demo-school" ? parsed : emptyDemoPayout();
  } catch {
    return emptyDemoPayout();
  }
}

export function writeDemoPayout(payout: SchoolPayout): SchoolPayout {
  localStorage.setItem(KEY, JSON.stringify(payout));
  return payout;
}

export function resolveDemoAccount(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, "");
  if (digits.endsWith("0000")) return "";
  return "BRIGHT FUTURE ACADEMY";
}

export function confirmDemoPayout(input: { bankCode: string; bankName: string; accountNumber: string; accountName: string }): SchoolPayout {
  const now = new Date().toISOString();
  return writeDemoPayout({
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
  });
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
