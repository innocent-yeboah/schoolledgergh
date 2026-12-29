import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildStudentViews, termScope } from "@/lib/domain";
import { DemoLedger } from "@/lib/demo/store";
import type { LedgerStorage } from "@/lib/data/cache";

class MemoryStorage implements LedgerStorage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("demo ledger corrections", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", new MemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts a new term without carrying the previous term's payments into the balance", () => {
    const demo = new DemoLedger();
    const before = demo.load();
    const school = before.school!;
    const paid = buildStudentViews(before.students, before.payments, termScope(school)).find((student) => student.id === "S-KOJO");
    expect(paid?.status).toBe("paid");

    demo.saveSchool({ ...school, term: "Term 2" });
    const after = demo.load();
    const reset = buildStudentViews(after.students, after.payments, termScope(after.school!)).find((student) => student.id === "S-KOJO");
    expect(reset).toMatchObject({ paid: 0, balance: 400, status: "owing" });
    expect(after.payments.some((payment) => payment.id === "P-KOJO" && payment.term === school.term)).toBe(true);
  });

  it("voids a payment without deleting it and restores the balance", () => {
    const demo = new DemoLedger();
    demo.voidPayment("P-AMA", "Entered on the wrong student");
    const snapshot = demo.load();
    const ama = buildStudentViews(snapshot.students, snapshot.payments, termScope(snapshot.school!)).find((student) => student.id === "S-AMA");
    expect(ama).toMatchObject({ paid: 0, status: "owing" });
    expect(snapshot.payments.find((payment) => payment.id === "P-AMA")).toMatchObject({
      status: "void",
      voidReason: "Entered on the wrong student",
      amount: 100,
    });
  });

  it("rejects a second payment with the same MoMo transaction ID", () => {
    const demo = new DemoLedger();
    demo.recordPayment({
      studentId: "S-ESI",
      amount: 50,
      method: "MTN Mobile Money",
      paidOn: "2026-12-12",
      txnId: "MM-DUP-1",
      notes: "First import",
    });
    expect(() =>
      demo.recordPayment({
        studentId: "S-KOF",
        amount: 50,
        method: "MTN Mobile Money",
        paidOn: "2026-12-12",
        txnId: "MM-DUP-1",
        notes: "Re-upload",
      }),
    ).toThrow(/already been used/);
  });

  it("refuses to delete a student with payments and keeps archived payments in the total", () => {
    const demo = new DemoLedger();
    expect(() => demo.removeStudent("S-KOJO")).toThrow(/Archive them/);
    demo.archiveStudent("S-KOJO");
    const snapshot = demo.load();
    const kojo = buildStudentViews(snapshot.students, snapshot.payments, termScope(snapshot.school!)).find((student) => student.id === "S-KOJO");
    expect(kojo).toMatchObject({ paid: 400, status: "paid" });
    expect(kojo?.archivedAt).toBeTruthy();
    expect(snapshot.payments.some((payment) => payment.studentId === "S-KOJO")).toBe(true);
  });
});
