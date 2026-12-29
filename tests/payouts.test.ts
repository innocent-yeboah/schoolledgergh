import { describe, expect, it, vi } from "vitest";
import { listGhanaSettlementBanks, resolveGhanaAccount } from "@/lib/paystack/banks";
import { canManagePayout } from "@/lib/staff/roles";
import { isVerifiedPayout, maskAccountNumber } from "@/lib/paystack/payout";
import { createOrUpdateSchoolSubaccount } from "@/lib/paystack/subaccount";

describe("school payouts", () => {
  it("lets only the owner change payout details", () => {
    expect(canManagePayout("owner")).toBe(true);
    expect(canManagePayout("bursar")).toBe(false);
    expect(canManagePayout("viewer")).toBe(false);
  });

  it("masks the account number and requires a verified zero-share subaccount", () => {
    expect(maskAccountNumber("0123456047")).toBe("******6047");
    expect(isVerifiedPayout({ status: "verified", subaccountCode: "ACCT_schooltest", percentageCharge: 0 })).toBe(true);
    expect(isVerifiedPayout({ status: "verified", subaccountCode: "ACCT_schooltest", percentageCharge: 10 })).toBe(false);
    expect(isVerifiedPayout({ status: "not_set", subaccountCode: null, percentageCharge: 0 })).toBe(false);
  });

  it("lists Ghana bank settlement accounts and ignores mobile money", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain("country=ghana");
      expect(url).toContain("type=ghipss");
      return new Response(JSON.stringify({
        status: true,
        data: [
          { name: "GCB Bank Limited", code: "040100", type: "ghipss", country: "Ghana", active: true, supports_transfer: true },
          { name: "MTN Mobile Money", code: "MTN", type: "mobile_money", country: "Ghana", active: true, supports_transfer: true },
          { name: "Bank of Ghana", code: "010100", type: "ghipss", country: "Ghana", active: true, supports_transfer: true },
        ],
        meta: { pageCount: 1 },
      }), { status: 200 });
    });
    const result = await listGhanaSettlementBanks({ PAYSTACK_SECRET_KEY: "sk_test_secret" }, fetchImpl);
    expect(result).toEqual({ ok: true, banks: [{ name: "GCB Bank Limited", code: "040100" }] });
  });

  it("does not call Paystack for banks or resolve when keys are missing", async () => {
    const fetchImpl = vi.fn();
    await expect(listGhanaSettlementBanks({}, fetchImpl)).resolves.toMatchObject({ ok: false, error: "Online payments not configured." });
    await expect(resolveGhanaAccount({ accountNumber: "0123456047", bankCode: "040100", env: {}, fetchImpl })).resolves.toMatchObject({
      ok: false,
      error: "Online payments not configured.",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("creates a subaccount with a 0% main-account share", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { percentage_charge: number; account_number: string };
      expect(body.percentage_charge).toBe(0);
      expect(body.account_number).toBe("0123456047");
      return new Response(JSON.stringify({
        status: true,
        data: {
          subaccount_code: "ACCT_schooltest",
          account_name: "AMA SCHOOL",
          settlement_bank: "GCB Bank Limited",
          percentage_charge: 0,
          is_verified: false,
          active: true,
        },
      }), { status: 200 });
    });
    const result = await createOrUpdateSchoolSubaccount({
      businessName: "Ama School",
      bankCode: "040100",
      accountNumber: "0123456047",
      env: { PAYSTACK_SECRET_KEY: "sk_test_secret" },
      fetchImpl,
    });
    expect(result).toMatchObject({ ok: true, subaccount: { subaccountCode: "ACCT_schooltest", percentageCharge: 0 } });
    expect(JSON.stringify(result)).not.toContain("sk_test_secret");
  });

  it("refuses a subaccount that would send a share to the main account", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      status: true,
      data: {
        subaccount_code: "ACCT_schooltest",
        percentage_charge: 15,
        account_name: "AMA SCHOOL",
      },
    }), { status: 200 }));
    const result = await createOrUpdateSchoolSubaccount({
      businessName: "Ama School",
      bankCode: "040100",
      accountNumber: "0123456047",
      env: { PAYSTACK_SECRET_KEY: "sk_test_secret" },
      fetchImpl,
    });
    expect(result.ok).toBe(false);
  });
});
