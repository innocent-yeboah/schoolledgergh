import { createHash } from "node:crypto";
import { hashPortalToken } from "@/lib/portal/token";
import type { PortalSnapshot } from "@/lib/portal/types";

export const FIXTURE_VALID_TOKEN = fixtureToken("schoolledger-e2e-valid-portal");
export const FIXTURE_PAYOUT_TOKEN = fixtureToken("schoolledger-e2e-payout-portal");
export const FIXTURE_REVOKED_TOKEN = fixtureToken("schoolledger-e2e-revoked-portal");
export const FIXTURE_PAYMENT_ID = "P-E2E-AMA";

export function portalFixtureEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.PORTAL_FIXTURE !== "1") return false;
  const appEnv = (env.APP_ENV || env.NEXT_PUBLIC_APP_ENV || "development").trim();
  return appEnv !== "production";
}

export function fixturePortalSnapshot(token: string): PortalSnapshot | null {
  if (!portalFixtureEnabled()) return null;
  if (token === FIXTURE_REVOKED_TOKEN) return null;
  if (token !== FIXTURE_VALID_TOKEN && token !== FIXTURE_PAYOUT_TOKEN) return null;
  return {
    schoolName: "Bright Future Academy",
    schoolMotto: "Excellence through discipline",
    schoolPhone: "0244123456",
    studentName: "Ama Owusu",
    className: "Basic 2",
    term: "Term 1",
    academicYear: "2026/2027",
    termFee: 350,
    amountPaid: 100,
    balance: 250,
    status: "partial",
    payRef: "SLP-E2EAMA01",
    momoNumber: "0244123456",
    momoMerchantName: "Bright Future Academy",
    payments: [
      {
        id: FIXTURE_PAYMENT_ID,
        receiptNo: `SLR-${FIXTURE_PAYMENT_ID}`,
        amount: 100,
        method: "MTN Mobile Money",
        paidOn: "2026-12-01",
        txnId: "SL-DEMO-AMA",
        term: "Term 1",
        academicYear: "2026/2027",
      },
    ],
    earlierPayments: [
      {
        id: "P-E2E-AMA-OLD",
        receiptNo: "SLR-P-E2E-AMA-OLD",
        amount: 350,
        method: "Cash",
        paidOn: "2026-08-12",
        txnId: "SL-OLD-AMA",
        term: "Term 3",
        academicYear: "2025/2026",
      },
    ],
  };
}

export function fixturePortalPaystackEnabled(token: string): boolean {
  return portalFixtureEnabled() && token === FIXTURE_PAYOUT_TOKEN;
}

export function fixtureTokenHash(token: string): string {
  return hashPortalToken(token);
}

function fixtureToken(seed: string): string {
  return createHash("sha256").update(seed).digest("base64url").slice(0, 43);
}
