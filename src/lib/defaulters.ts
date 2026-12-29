import { roundMoney } from "@/lib/format";
import type { StudentView } from "@/lib/types";

export type DefaulterSort = "balance-desc" | "balance-asc" | "name";

export type DefaulterFilters = {
  className?: string;
  minBalance?: number;
  sort?: DefaulterSort;
};

export type DefaulterRow = {
  id: string;
  name: string;
  className: string;
  termFee: number;
  paid: number;
  balance: number;
  lastPaymentOn: string | null;
  parentPhone: string;
  parentName: string;
};

export function listDefaulters(students: StudentView[], filters: DefaulterFilters = {}): DefaulterRow[] {
  const minBalance = Number.isFinite(filters.minBalance) ? Number(filters.minBalance) : 0;
  const className = filters.className?.trim() ?? "";
  const rows = students
    .filter((student) => !student.archivedAt)
    .filter((student) => student.balance > 0.001)
    .filter((student) => !className || student.className === className)
    .filter((student) => student.balance + 0.001 >= minBalance)
    .map((student) => ({
      id: student.id,
      name: `${student.firstName} ${student.lastName}`.trim(),
      className: student.className,
      termFee: student.termFee,
      paid: student.paid,
      balance: student.balance,
      lastPaymentOn: student.lastPaymentOn,
      parentPhone: student.parentPhone,
      parentName: student.parentName,
    }));

  const sort = filters.sort ?? "balance-desc";
  rows.sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "balance-asc") return a.balance - b.balance || a.name.localeCompare(b.name);
    return b.balance - a.balance || a.name.localeCompare(b.name);
  });
  return rows;
}

export function defaultersTotal(rows: DefaulterRow[]): number {
  return roundMoney(rows.reduce((sum, row) => sum + row.balance, 0));
}

export function defaultersCsv(rows: DefaulterRow[]): unknown[][] {
  return [
    ["Student", "ID", "Class", "Fee due", "Paid", "Balance", "Last payment", "Parent", "Parent phone"],
    ...rows.map((row) => [
      row.name,
      row.id,
      row.className,
      row.termFee.toFixed(2),
      row.paid.toFixed(2),
      row.balance.toFixed(2),
      row.lastPaymentOn ?? "",
      row.parentName,
      row.parentPhone,
    ]),
  ];
}

export function bulkReminderText(
  schoolName: string,
  term: string,
  academicYear: string,
  rows: DefaulterRow[],
): string {
  const lines = rows.map(
    (row) => `${row.name} (${row.className}) owes GH₵${row.balance.toFixed(2)}. Parent: ${row.parentName} ${row.parentPhone}`,
  );
  return [`Fee reminders from ${schoolName} for ${term} (${academicYear}).`, "", ...lines].join("\n");
}
