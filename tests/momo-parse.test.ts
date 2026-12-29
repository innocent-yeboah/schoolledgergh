import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { parseAmount, parseStatementCsv, parseStatementDate } from "@/lib/momo/parse";
import { assertStatementFile } from "@/lib/momo/limits";

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/momo/${name}`, import.meta.url), "utf8");
}

describe("MoMo statement parser", () => {
  it("reads an MTN merchant debit/credit statement and keeps only incoming credits", () => {
    const parsed = parseStatementCsv(fixture("mtn-merchant-debit-credit.csv"));
    expect(parsed.mappingComplete).toBe(true);
    expect(parsed.provider).toBe("mtn");
    expect(parsed.credits.map((row) => row.txnId)).toEqual(["MM261201001", "MM261201002", "MM261201003"]);
    expect(parsed.credits[0]).toMatchObject({ amount: 250, paidOn: "2026-12-01", payerPhone: "0202002200" });
    expect(parsed.credits[1].amount).toBe(300);
    expect(parsed.skippedDebits).toBeGreaterThanOrEqual(2);
  });

  it("reads the MTN app signed-amount layout used on Ghana wallet exports", () => {
    const parsed = parseStatementCsv(fixture("mtn-app-signed-amount.csv"));
    expect(parsed.credits).toHaveLength(4);
    expect(parsed.credits.map((row) => row.amount)).toEqual([250, 300, 200, 400]);
    expect(parsed.skippedDebits).toBe(1);
    expect(parsed.credits[0].payerName).toMatch(/Yaa Owusu/);
  });

  it("reads the MTN partner API layout and ignores failed or debit rows", () => {
    const parsed = parseStatementCsv(fixture("mtn-partner-api.csv"));
    expect(parsed.credits.map((row) => row.txnId)).toEqual(["partner-1001", "partner-1004"]);
    expect(parsed.credits[1].amount).toBe(1200.5);
    expect(parsed.credits[0].paidOn).toBe("2026-12-03");
  });

  it("reads a Telecel Cash paid-in / withdrawn statement", () => {
    const parsed = parseStatementCsv(fixture("telecel-cash.csv"));
    expect(parsed.provider).toBe("telecel");
    expect(parsed.credits.map((row) => row.txnId)).toEqual(["SYN-TEL-FEE-1", "SYN-TEL-FEE-4"]);
    expect(parsed.credits[0]).toMatchObject({ amount: 350, payerPhone: "0555003300" });
  });

  it("reads a semicolon AirtelTigo file with GHS amounts and decimal commas", () => {
    const parsed = parseStatementCsv(fixture("airteltigo-semicolon.csv"));
    expect(parsed.provider).toBe("airteltigo");
    expect(parsed.credits.map((row) => ({ id: row.txnId, amount: row.amount }))).toEqual([
      { id: "AT-77881", amount: 150 },
      { id: "AT-77884", amount: 75.5 },
    ]);
  });

  it("asks for a manual mapping when the transaction ID column is missing", () => {
    const parsed = parseStatementCsv(fixture("unknown-layout.csv"));
    expect(parsed.mappingComplete).toBe(false);
    expect(parsed.headers).toContain("When");
    const remapped = parseStatementCsv(fixture("unknown-layout.csv"), {
      date: 0,
      narration: 1,
      amount: 2,
      name: 3,
      txnId: 1,
    });
    expect(remapped.mappingComplete).toBe(true);
    expect(remapped.credits).toHaveLength(2);
  });

  it("parses Ghana dates, currency strings, and rejects oversized files", () => {
    expect(parseStatementDate("12/12/2026 09:14")).toBe("2026-12-12");
    expect(parseStatementDate("2026-12-01 09:14:02")).toBe("2026-12-01");
    expect(parseAmount("GHS 1,250.00")).toBe(1250);
    expect(parseAmount("+250.00")).toBe(250);
    expect(parseAmount("(50.00)")).toBe(-50);
    expect(() => assertStatementFile({ name: "statement.csv", size: 2_000_000 })).toThrow(/1 MB/);
  });
});

describe("CSV export safety", () => {
  it("prefixes formula-like cells so a spreadsheet does not execute them", () => {
    expect(csvCell("=cmd")).toBe(`"'=cmd"`);
    expect(toCsv([["=1+1", "Ama"]])).toContain(`"'=1+1"`);
  });
});
