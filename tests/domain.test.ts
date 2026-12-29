import { describe, expect, it } from "vitest";
import { assertAcademicPeriod, periodLabel, suggestedAcademicPeriod } from "@/lib/academic";
import { summarizeSchools } from "@/lib/admin/summary";
import { decideRedirect } from "@/lib/auth/redirect";
import { csvCell, toCsv } from "@/lib/csv";
import {
  annotatePayments,
  buildStudentViews,
  feeStatus,
  fillTemplate,
  studentRemovalBlock,
  validatePayment,
  validateVoidReason,
} from "@/lib/domain";
import { bulkBccMailto, individualMailto } from "@/lib/email/mailto";
import { toGhInternational, whatsAppLink } from "@/lib/phone";
import type { PaymentRecord, StudentRecord } from "@/lib/types";

describe("academic period", () => {
  it("suggests a Ghana term from the date instead of a fixed year", () => {
    expect(suggestedAcademicPeriod(new Date(2026, 9, 12))).toEqual({ term: "Term 1", academicYear: "2026/2027" });
    expect(suggestedAcademicPeriod(new Date(2026, 0, 12))).toEqual({ term: "Term 2", academicYear: "2025/2026" });
    expect(suggestedAcademicPeriod(new Date(2026, 5, 1))).toEqual({ term: "Term 3", academicYear: "2025/2026" });
  });

  it("refuses to save a blank period", () => {
    expect(() => assertAcademicPeriod("  ", "2026/2027")).toThrow(/term and the academic year/);
    expect(periodLabel("", "")).toBe("Set term in Settings");
  });
});

describe("balances", () => {
  const student: StudentRecord = {
    id: "S1",
    schoolId: "school",
    firstName: "Ama",
    lastName: "Owusu",
    className: "Basic 2",
    gender: "Female",
    parentName: "Yaa Owusu",
    parentPhone: "0202002200",
    parentEmail: "",
    termFee: 350,
    archivedAt: null,
    portalPayRef: "SLP-AMAOWUSU",
  };
  const term = { term: "Term 1", academicYear: "2026/2027" };

  it("derives paid, balance, and status from payments", () => {
    const views = buildStudentViews([student], [pay("P1", 100, "2026-10-01"), pay("P2", 50, "2026-10-02")], term);
    expect(views[0]).toMatchObject({ paid: 150, balance: 200, status: "partial" });
    expect(feeStatus(350, 0)).toBe("owing");
    expect(feeStatus(350, 350)).toBe("paid");
  });

  it("ignores payments from another term and voided payments", () => {
    const previous = { ...pay("P0", 350, "2026-06-01"), term: "Term 3", academicYear: "2025/2026" };
    const voided = {
      ...pay("P9", 200, "2026-10-03"),
      status: "void" as const,
      voidReason: "Wrong student",
      voidedAt: "2026-10-03T12:00:00.000Z",
      voidedBy: "user-1",
    };
    const views = buildStudentViews([student], [pay("P1", 100, "2026-10-01"), previous, voided], term);
    expect(views[0]).toMatchObject({ paid: 100, balance: 250, status: "partial" });
    const history = annotatePayments([student], [pay("P1", 100, "2026-10-01"), voided]);
    expect(history).toHaveLength(2);
    expect(history.find((payment) => payment.id === "P9")).toMatchObject({ status: "void", balanceAfter: null, voidReason: "Wrong student" });
  });

  it("keeps an archived student's current-term payments in the balance", () => {
    const archived = { ...student, archivedAt: "2026-10-04T00:00:00.000Z" };
    const views = buildStudentViews([archived], [pay("P1", 100, "2026-10-01")], term);
    expect(views[0]).toMatchObject({ paid: 100, balance: 250, archivedAt: archived.archivedAt });
  });

  it("blocks deleting a student who has payment history", () => {
    expect(studentRemovalBlock("S1", [pay("P1", 100, "2026-10-01")])).toMatch(/Archive them/);
    expect(studentRemovalBlock("S2", [pay("P1", 100, "2026-10-01")])).toBeNull();
    expect(() => validateVoidReason("  ")).toThrow(/void reason/i);
    expect(validateVoidReason("  Duplicate receipt  ")).toBe("Duplicate receipt");
  });

  it("fills a reminder template from the student balance", () => {
    const message = fillTemplate("Dear {parent_name}, {student_name} owes GH₵{balance} for {term}.", {
      parent_name: "Yaa Owusu",
      student_name: "Ama Owusu",
      balance: "200.00",
      term: "Term 1",
    });
    expect(message).toBe("Dear Yaa Owusu, Ama Owusu owes GH₵200.00 for Term 1.");
  });

  it("rejects a payment above the derived balance", () => {
    const view = { ...student, paid: 300, balance: 50, status: "partial" as const, lastPaymentOn: null, lastMethod: null };
    expect(() => validatePayment(view, { studentId: "S1", amount: 80, method: "Cash", paidOn: "2026-10-12", txnId: "", notes: "" })).toThrow(/outstanding/);
    expect(validatePayment(view, { studentId: "S1", amount: 50, method: "Cash", paidOn: "2026-10-12", txnId: "MOMO1", notes: "note" }).txnId).toBe("MOMO1");
  });
});

describe("parent email privacy", () => {
  const emails = ["ama@parent.test", "kofi@parent.test"];

  it("puts bulk recipients in BCC and not in To", () => {
    const link = bulkBccMailto({ bcc: emails, subject: "Fees", body: "Please pay." });
    expect(link.startsWith("mailto:?")).toBe(true);
    expect(link).toContain("bcc=");
    expect(link.split("?")[0]).not.toContain("@");
    expect(decodeURIComponent(link)).toContain("ama@parent.test");
    expect(decodeURIComponent(link)).toContain("kofi@parent.test");
  });

  it("addresses one parent at a time", () => {
    const link = individualMailto({ to: emails[0], subject: "Balance", body: "GH₵20" });
    expect(link.startsWith(`mailto:${encodeURIComponent(emails[0])}`)).toBe(true);
    expect(link).not.toContain(emails[1]);
  });
});

describe("phones and csv", () => {
  it("normalises Ghana numbers for WhatsApp", () => {
    expect(toGhInternational("0244123456")).toBe("233244123456");
    expect(whatsAppLink("0244123456", "Hello")).toBe("https://wa.me/233244123456?text=Hello");
    expect(toGhInternational("123")).toBeNull();
  });

  it("escapes spreadsheet formulas and quotes", () => {
    expect(csvCell('=cmd|"/c calc"!A0')).toBe(`"'=cmd|""/c calc""!A0"`);
    expect(toCsv([["Ama", "Owusu"]])).toBe(`"Ama","Owusu"`);
  });
});

describe("routing", () => {
  it("keeps demo and signed-out visitors on the right screen", () => {
    expect(decideRedirect({ pathname: "/", demo: "", signedIn: false, supabaseConfigured: false })).toBe("/login");
    expect(decideRedirect({ pathname: "/app", demo: "", signedIn: false, supabaseConfigured: true })).toBe("/login");
    expect(decideRedirect({ pathname: "/", demo: "school", signedIn: false, supabaseConfigured: false })).toBe("/app");
    expect(decideRedirect({ pathname: "/admin", demo: "school", signedIn: false, supabaseConfigured: true })).toBe("/app");
    expect(decideRedirect({ pathname: "/app", demo: "admin", signedIn: false, supabaseConfigured: true })).toBe("/admin");
    expect(decideRedirect({ pathname: "/admin", demo: "", signedIn: true, supabaseConfigured: true })).toBe("/app");
    expect(decideRedirect({ pathname: "/admin/schools", demo: "", signedIn: true, supabaseConfigured: true, admin: false })).toBe("/app");
    expect(decideRedirect({ pathname: "/admin", demo: "admin", signedIn: true, supabaseConfigured: true, admin: false })).toBe("/app");
    expect(decideRedirect({ pathname: "/admin", demo: "", signedIn: true, supabaseConfigured: true, admin: true })).toBeNull();
    expect(decideRedirect({ pathname: "/app", demo: "", signedIn: true, supabaseConfigured: true })).toBeNull();
    expect(decideRedirect({ pathname: "/api/sms/send", demo: "", signedIn: false, supabaseConfigured: true })).toBeNull();
    expect(decideRedirect({ pathname: "/privacy", demo: "", signedIn: false, supabaseConfigured: true })).toBeNull();
    expect(decideRedirect({ pathname: "/terms", demo: "", signedIn: false, supabaseConfigured: true })).toBeNull();
    expect(decideRedirect({ pathname: "/privacy", demo: "", signedIn: true, supabaseConfigured: true })).toBeNull();
  });
});

describe("admin totals", () => {
  it("counts students and sums payments per school", () => {
    const rows = summarizeSchools(
      [
        {
          id: "s1",
          user_id: "u1",
          name: "Harbour",
          admin_name: "Kwesi",
          phone: "020",
          email: "a@school.test",
          address: "",
          term: "Term 1",
          academic_year: "2026/2027",
          created_at: "2026-10-01",
        },
      ],
      [{ school_id: "s1" }, { school_id: "s1" }, { school_id: "s1", archived_at: "2026-10-04T00:00:00.000Z" }],
      [
        { school_id: "s1", amount: "10.50", term: "Term 1", academic_year: "2026/2027", status: "recorded" },
        { school_id: "s1", amount: 4.5, term: "Term 1", academic_year: "2026/2027", status: "recorded" },
        { school_id: "s1", amount: 90, term: "Term 3", academic_year: "2025/2026", status: "recorded" },
        { school_id: "s1", amount: 20, term: "Term 1", academic_year: "2026/2027", status: "void" },
      ],
    );
    expect(rows[0]).toMatchObject({ studentCount: 2, feesCollected: 15, academicYear: "2026/2027" });
  });
});

function pay(id: string, amount: number, paidOn: string): PaymentRecord {
  return {
    id,
    studentId: "S1",
    studentName: "Ama Owusu",
    className: "Basic 2",
    amount,
    method: "Cash",
    paidOn,
    txnId: id,
    notes: "",
    createdAt: `${paidOn}T00:00:00.000Z`,
    term: "Term 1",
    academicYear: "2026/2027",
    status: "recorded",
    voidReason: "",
    voidedAt: null,
    voidedBy: null,
  };
}
