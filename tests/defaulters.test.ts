import { describe, expect, it } from "vitest";
import { csvCell } from "@/lib/csv";
import { defaultersCsv, defaultersTotal, listDefaulters } from "@/lib/defaulters";
import { buildStudentViews } from "@/lib/domain";
import type { PaymentRecord, StudentRecord } from "@/lib/types";

const term = { term: "Term 1", academicYear: "2026/2027" };

describe("defaulters list", () => {
  const students: StudentRecord[] = [
    student("S-AMA", "Ama", "Owusu", "Basic 2", 350, null),
    student("S-ESI", "Esi", "Boateng", "KG 1", 300, null),
    student("S-KOJO", "Kojo", "Mensah", "Basic 4", 400, null),
    student("S-OLD", "Yaw", "Darko", "Basic 6", 400, "2026-12-01T00:00:00Z"),
  ];
  const payments: PaymentRecord[] = [
    payment("P1", "S-AMA", 100, "recorded", "Term 1"),
    payment("P2", "S-KOJO", 400, "recorded", "Term 1"),
    payment("P3", "S-ESI", 300, "void", "Term 1"),
    payment("P4", "S-OLD", 50, "recorded", "Term 1"),
    payment("P5", "S-AMA", 50, "recorded", "Term 2"),
  ];
  const views = buildStudentViews(students, payments, term);

  it("lists current-term balances and excludes archived students and voided payments", () => {
    const rows = listDefaulters(views);
    expect(rows.map((row) => row.id)).toEqual(["S-ESI", "S-AMA"]);
    expect(rows.find((row) => row.id === "S-ESI")).toMatchObject({ paid: 0, balance: 300 });
    expect(rows.find((row) => row.id === "S-AMA")).toMatchObject({ paid: 100, balance: 250, lastPaymentOn: "2026-12-01" });
    expect(defaultersTotal(rows)).toBe(550);
  });

  it("filters by class and minimum balance and sorts by balance", () => {
    expect(listDefaulters(views, { className: "KG 1" }).map((row) => row.id)).toEqual(["S-ESI"]);
    expect(listDefaulters(views, { minBalance: 260 }).map((row) => row.id)).toEqual(["S-ESI"]);
    expect(listDefaulters(views, { sort: "balance-asc" }).map((row) => row.id)).toEqual(["S-AMA", "S-ESI"]);
  });

  it("exports defaulters with formula-injection protection", () => {
    const csv = defaultersCsv([{
      id: "S1",
      name: "=HACK",
      className: "Basic 1",
      termFee: 350,
      paid: 0,
      balance: 350,
      lastPaymentOn: null,
      parentPhone: "0244000000",
      parentName: "Parent",
    }]);
    expect(csvCell(csv[1][0])).toBe(`"'=HACK"`);
  });
});

function student(
  id: string,
  firstName: string,
  lastName: string,
  className: string,
  termFee: number,
  archivedAt: string | null,
): StudentRecord {
  return {
    id,
    schoolId: "demo",
    firstName,
    lastName,
    className,
    gender: "",
    parentName: "Parent",
    parentPhone: "0244000000",
    parentEmail: "",
    termFee,
    archivedAt,
    portalPayRef: `SLP-${id.replace(/[^A-Z0-9]/gi, "").slice(-8).toUpperCase().padEnd(8, "X")}`,
  };
}

function payment(id: string, studentId: string, amount: number, status: "recorded" | "void", termName: string): PaymentRecord {
  return {
    id,
    studentId,
    studentName: studentId,
    className: "Basic 2",
    amount,
    method: "Cash",
    paidOn: "2026-12-01",
    txnId: id,
    notes: "",
    createdAt: "2026-12-01T00:00:00Z",
    term: termName,
    academicYear: "2026/2027",
    status,
    voidReason: status === "void" ? "Entered twice" : "",
    voidedAt: status === "void" ? "2026-12-02T00:00:00Z" : null,
    voidedBy: status === "void" ? "demo" : null,
  };
}
