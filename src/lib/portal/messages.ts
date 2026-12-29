import { formatCedis } from "@/lib/format";
import type { PortalPayment, PortalSnapshot } from "@/lib/portal/types";

export function portalInviteMessage(input: {
  parentName: string;
  studentName: string;
  className: string;
  term: string;
  academicYear: string;
  balance: number;
  schoolName: string;
  schoolPhone: string;
  portalUrl: string;
}): string {
  return [
    `Dear ${input.parentName},`,
    "",
    `Fee update for ${input.term} (${input.academicYear}).`,
    `Student: ${input.studentName} (${input.className})`,
    `Balance: ${formatCedis(input.balance)}`,
    "",
    "Open this private page to see payments, receipts, and how to pay:",
    input.portalUrl,
    "",
    input.schoolPhone ? `Help: ${input.schoolPhone}` : "",
    `— ${input.schoolName}`,
  ].filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
}

export function portalReceiptShareText(snapshot: Pick<PortalSnapshot, "schoolName" | "studentName" | "className">, payment: PortalPayment): string {
  return [
    snapshot.schoolName,
    `Receipt ${payment.receiptNo}`,
    `Student: ${snapshot.studentName} (${snapshot.className})`,
    `Amount: ${formatCedis(payment.amount)}`,
    `Date: ${payment.paidOn}`,
    `Method: ${payment.method}`,
    `Reference: ${payment.txnId}`,
  ].join("\n");
}

export function bulkPortalReminderText(
  schoolName: string,
  term: string,
  academicYear: string,
  rows: Array<{ name: string; className: string; balance: number; parentName: string; portalUrl: string }>,
): string {
  const lines = rows.map(
    (row) =>
      `${row.name} (${row.className}) owes ${formatCedis(row.balance)}. Parent: ${row.parentName}\n${row.portalUrl}`,
  );
  return [`Fee pages from ${schoolName} for ${term} (${academicYear}).`, "", ...lines].join("\n");
}
