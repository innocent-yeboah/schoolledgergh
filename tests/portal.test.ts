import { describe, expect, it } from "vitest";
import { decideSettlement } from "@/lib/paystack/settle";
import { paystackMode } from "@/lib/paystack/adapter";
import { FIXTURE_REVOKED_TOKEN, FIXTURE_VALID_TOKEN, fixturePortalSnapshot, portalFixtureEnabled } from "@/lib/portal/fixture";
import { momoFallback, buildPortalSnapshot, portalSnapshotLeaksPrivateData, validatePortalPayAmount } from "@/lib/portal/snapshot";
import {
  PORTAL_PAY_REF_ALPHABET,
  createPortalPayRef,
  createPortalToken,
  hashPortalToken,
  hashesMatch,
  isPortalToken,
} from "@/lib/portal/token";
import { resetRateLimitForTests, takeRateLimit } from "@/lib/portal/rate-limit";
import type { PaymentRecord, SchoolProfile, StudentRecord } from "@/lib/types";

const school: SchoolProfile = {
  id: "school-a",
  userId: "user-a",
  name: "Ama School",
  adminName: "Ama",
  phone: "0244000000",
  email: "ama@school.test",
  address: "",
  motto: "",
  term: "Term 1",
  academicYear: "2026/2027",
  feedingFee: 15,
  classFees: {},
  tplPayment: "",
  tplReminder: "",
  momoNumber: "0244123456",
  momoMerchantName: "Ama School",
};

const ama: StudentRecord = student("S-AMA", "Ama", "Owusu", "0202002200", 350, "SLP-AMAOWUSU");
const esi: StudentRecord = student("S-ESI", "Esi", "Boateng", "0555003300", 300, "SLP-ESIBOAT1");

describe("portal tokens", () => {
  it("creates a long unguessable token and stores only a hash", () => {
    const token = createPortalToken();
    expect(isPortalToken(token)).toBe(true);
    expect(token).toHaveLength(43);
    const hash = hashPortalToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);
    expect(hashesMatch(hash, hashPortalToken(token))).toBe(true);
    expect(hashesMatch(hash, hashPortalToken(createPortalToken()))).toBe(false);
  });

  it("creates a 10-character MoMo reference with no padding or ambiguous characters", () => {
    expect(PORTAL_PAY_REF_ALPHABET).not.toMatch(/[01IO]/);
    const refs = Array.from({ length: 50 }, () => createPortalPayRef());
    const suffixes = new Set(refs.map((ref) => ref.slice(-2)));
    for (const ref of refs) {
      expect(ref).toMatch(/^SLP-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
      expect(ref.slice(4)).toHaveLength(10);
      expect(ref).not.toMatch(/[01IO]/);
    }
    expect(suffixes.size).toBeGreaterThan(1);
    expect(refs.every((ref) => ref.endsWith("AA"))).toBe(false);
  });

  it("treats a revoked fixture token as invalid", () => {
    expect(portalFixtureEnabled({ PORTAL_FIXTURE: "1", APP_ENV: "development" })).toBe(true);
    expect(portalFixtureEnabled({ PORTAL_FIXTURE: "1", APP_ENV: "production" })).toBe(false);
    const previous = process.env.PORTAL_FIXTURE;
    const previousEnv = process.env.APP_ENV;
    process.env.PORTAL_FIXTURE = "1";
    process.env.APP_ENV = "development";
    try {
      expect(fixturePortalSnapshot(FIXTURE_VALID_TOKEN)?.studentName).toBe("Ama Owusu");
      expect(fixturePortalSnapshot(FIXTURE_REVOKED_TOKEN)).toBeNull();
    } finally {
      process.env.PORTAL_FIXTURE = previous;
      process.env.APP_ENV = previousEnv;
    }
  });
});

describe("portal snapshot", () => {
  const payments: PaymentRecord[] = [
    payment("P-AMA", "S-AMA", "Ama Owusu", 100, "recorded", "Term 1"),
    payment("P-VOID", "S-AMA", "Ama Owusu", 50, "void", "Term 1"),
    payment("P-OLD", "S-AMA", "Ama Owusu", 350, "recorded", "Term 3", "2025/2026"),
    payment("P-ESI", "S-ESI", "Esi Boateng", 300, "recorded", "Term 1"),
  ];

  it("shows one student, hides voids, and keeps earlier terms apart", () => {
    const snapshot = buildPortalSnapshot({ school, student: ama, payments });
    expect(snapshot.studentName).toBe("Ama Owusu");
    expect(snapshot.amountPaid).toBe(100);
    expect(snapshot.balance).toBe(250);
    expect(snapshot.status).toBe("partial");
    expect(snapshot.payments.map((row) => row.id)).toEqual(["P-AMA"]);
    expect(snapshot.earlierPayments.map((row) => row.id)).toEqual(["P-OLD"]);
    expect(JSON.stringify(snapshot)).not.toContain("P-VOID");
    expect(JSON.stringify(snapshot)).not.toContain("Esi Boateng");
    expect(JSON.stringify(snapshot)).not.toContain("0555003300");
    expect(JSON.stringify(snapshot)).not.toContain("0202002200");
    expect(portalSnapshotLeaksPrivateData(snapshot)).toBe(false);
    expect(snapshot).not.toHaveProperty("parentPhone");
    expect(buildPortalSnapshot({ school, student: esi, payments }).studentName).toBe("Esi Boateng");
  });

  it("falls back to the school MoMo details when Paystack is off", () => {
    expect(paystackMode({})).toBe("missing");
    const snapshot = buildPortalSnapshot({ school, student: ama, payments: [] });
    const fallback = momoFallback(snapshot, 350);
    expect(fallback).toMatchObject({
      momoNumber: "0244123456",
      momoMerchantName: "Ama School",
      payRef: "SLP-AMAOWUSU",
      amount: 350,
      missingMomoDetails: false,
    });
    expect(momoFallback({ ...snapshot, momoNumber: "" }, 100).missingMomoDetails).toBe(true);
  });

  it("rejects a parent amount above the outstanding balance", () => {
    expect(validatePortalPayAmount(250, 100)).toBe(100);
    expect(() => validatePortalPayAmount(250, 251)).toThrow(/outstanding balance/);
    expect(() => validatePortalPayAmount(0, 10)).toThrow(/paid in full/);
  });
});

describe("portal payment recording", () => {
  it("records a verified charge once and treats a second delivery as a duplicate", () => {
    const first = decideSettlement({
      reference: "slgh.portal.1",
      amountCedis: 100,
      currency: "GHS",
      status: "success",
      channel: "mobile_money",
      metadataStudentId: "S-AMA",
      metadataSchoolId: "school-a",
      chargeSubaccountCode: "ACCT_amaschool",
      expectedSubaccountCode: "ACCT_amaschool",
      link: { studentId: "S-AMA", schoolId: "school-a", amount: 100, status: "pending", subaccountCode: "ACCT_amaschool" },
      existingPayment: false,
      outstanding: 250,
    });
    expect(first).toEqual({ action: "record", amount: 100, method: "Paystack" });

    const duplicate = decideSettlement({
      reference: "slgh.portal.1",
      amountCedis: 100,
      currency: "GHS",
      status: "success",
      channel: "mobile_money",
      metadataStudentId: "S-AMA",
      metadataSchoolId: "school-a",
      chargeSubaccountCode: "ACCT_amaschool",
      expectedSubaccountCode: "ACCT_amaschool",
      link: { studentId: "S-AMA", schoolId: "school-a", amount: 100, status: "paid", subaccountCode: "ACCT_amaschool" },
      existingPayment: true,
      outstanding: 150,
    });
    expect(duplicate).toEqual({ action: "duplicate" });

    const overpay = decideSettlement({
      reference: "slgh.portal.2",
      amountCedis: 300,
      currency: "GHS",
      status: "success",
      channel: "mobile_money",
      metadataStudentId: "S-AMA",
      metadataSchoolId: "school-a",
      chargeSubaccountCode: "ACCT_amaschool",
      expectedSubaccountCode: "ACCT_amaschool",
      link: { studentId: "S-AMA", schoolId: "school-a", amount: 300, status: "pending", subaccountCode: "ACCT_amaschool" },
      existingPayment: false,
      outstanding: 250,
    });
    expect(overpay.action).toBe("ignore");

    const noSubaccount = decideSettlement({
      reference: "slgh.portal.3",
      amountCedis: 100,
      currency: "GHS",
      status: "success",
      channel: "mobile_money",
      metadataStudentId: "S-AMA",
      metadataSchoolId: "school-a",
      chargeSubaccountCode: "ACCT_amaschool",
      expectedSubaccountCode: null,
      link: { studentId: "S-AMA", schoolId: "school-a", amount: 100, status: "pending", subaccountCode: null },
      existingPayment: false,
      outstanding: 250,
    });
    expect(noSubaccount.action).toBe("ignore");
  });
});

describe("portal rate limit", () => {
  it("blocks a burst of token lookups from the same key", () => {
    resetRateLimitForTests();
    for (let i = 0; i < 3; i += 1) {
      expect(takeRateLimit("test-ip", 3, 60_000).ok).toBe(true);
    }
    expect(takeRateLimit("test-ip", 3, 60_000).ok).toBe(false);
  });
});

function student(
  id: string,
  firstName: string,
  lastName: string,
  parentPhone: string,
  termFee: number,
  portalPayRef: string,
): StudentRecord {
  return {
    id,
    schoolId: school.id,
    firstName,
    lastName,
    className: "Basic 2",
    gender: "",
    parentName: "Parent",
    parentPhone,
    parentEmail: "parent@example.com",
    termFee,
    archivedAt: null,
    portalPayRef,
  };
}

function payment(
  id: string,
  studentId: string,
  studentName: string,
  amount: number,
  status: "recorded" | "void",
  term: string,
  academicYear = "2026/2027",
): PaymentRecord {
  return {
    id,
    studentId,
    studentName,
    className: "Basic 2",
    amount,
    method: "Cash",
    paidOn: "2026-12-01",
    txnId: id,
    notes: "",
    createdAt: "2026-12-01T00:00:00Z",
    term,
    academicYear,
    status,
    voidReason: status === "void" ? "Entered twice" : "",
    voidedAt: status === "void" ? "2026-12-02T00:00:00Z" : null,
    voidedBy: status === "void" ? "user-a" : null,
  };
}
