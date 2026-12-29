import { describe, expect, it } from "vitest";
import { buildStudentViews } from "@/lib/domain";
import { recordedTxnIds, reviewCredits, suggestStudent } from "@/lib/momo/match";
import type { PaymentRecord, StudentRecord } from "@/lib/types";
import type { StatementCredit } from "@/lib/momo/parse";

const term = { term: "Term 1", academicYear: "2026/2027" };

const students: StudentRecord[] = [
  student("S-AMA", "Ama", "Owusu", "Basic 2", "Yaa Owusu", "0202002200", 350),
  student("S-ESI", "Esi", "Boateng", "KG 1", "Kwame Boateng", "0555003300", 300),
  student("S-KOF", "Kofi", "Asare", "Basic 9", "Efua Asare", "0501239876", 500),
  { ...student("S-OLD", "Kojo", "Mensah", "Basic 4", "Akua Mensah", "0244001100", 400), archivedAt: "2026-12-01T00:00:00Z" },
];

const payments: PaymentRecord[] = [
  payment("P-AMA", "S-AMA", "Ama Owusu", 100, "SL-DEMO-AMA"),
];

describe("MoMo matching", () => {
  const views = buildStudentViews(students, payments, term);

  it("matches a credit from student ID, name, parent phone, and outstanding amount", () => {
    const suggestion = suggestStudent(credit({
      txnId: "MM1",
      amount: 250,
      narration: "Ama Owusu S-AMA Basic 2",
      payerPhone: "0202002200",
      payerName: "Yaa Owusu",
    }), views.filter((row) => !row.archivedAt));
    expect(suggestion.studentId).toBe("S-AMA");
    expect(suggestion.confidence).toBe("high");
    expect(suggestion.reason).toMatch(/student ID|parent phone|outstanding/i);
  });

  it("does not suggest an archived student", () => {
    const suggestion = suggestStudent(credit({
      txnId: "MM2",
      amount: 400,
      narration: "Kojo Mensah 0244001100",
      payerPhone: "0244001100",
      payerName: "Akua Mensah",
    }), views.filter((row) => !row.archivedAt));
    expect(suggestion.studentId).not.toBe("S-OLD");
  });

  it("marks a transaction ID that is already on the ledger", () => {
    const rows = reviewCredits(
      [credit({ txnId: "SL-DEMO-AMA", amount: 100, narration: "Ama", payerPhone: "0202002200", payerName: "Yaa" })],
      views,
      payments,
    );
    expect(rows[0].alreadyRecorded).toBe(true);
    expect(recordedTxnIds(payments).has("SL-DEMO-AMA")).toBe(true);
  });
});

function student(
  id: string,
  firstName: string,
  lastName: string,
  className: string,
  parentName: string,
  parentPhone: string,
  termFee: number,
): StudentRecord {
  return {
    id,
    schoolId: "demo",
    firstName,
    lastName,
    className,
    gender: "",
    parentName,
    parentPhone,
    parentEmail: "",
    termFee,
    archivedAt: null,
    portalPayRef: `SLP-${id.replace(/[^A-Z0-9]/gi, "").slice(-8).toUpperCase().padEnd(8, "X")}`,
  };
}

function payment(id: string, studentId: string, studentName: string, amount: number, txnId: string): PaymentRecord {
  return {
    id,
    studentId,
    studentName,
    className: "Basic 2",
    amount,
    method: "MTN Mobile Money",
    paidOn: "2026-12-01",
    txnId,
    notes: "",
    createdAt: "2026-12-01T00:00:00Z",
    term: "Term 1",
    academicYear: "2026/2027",
    status: "recorded",
    voidReason: "",
    voidedAt: null,
    voidedBy: null,
  };
}

function credit(input: Pick<StatementCredit, "txnId" | "amount" | "narration" | "payerPhone" | "payerName">): StatementCredit {
  return {
    rowNumber: 2,
    paidOn: "2026-12-01",
    raw: [],
    ...input,
  };
}
