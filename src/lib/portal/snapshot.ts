import { feeStatus, studentName } from "@/lib/domain";
import { roundMoney } from "@/lib/format";
import { receiptNumber } from "@/lib/portal/paths";
import type { PortalPayment, PortalSnapshot } from "@/lib/portal/types";
import type { PaymentRecord, SchoolProfile, StudentRecord } from "@/lib/types";

export function portalStatusLabel(status: PortalSnapshot["status"]): string {
  if (status === "paid") return "Paid in full";
  if (status === "partial") return "Part paid";
  return "Owing";
}

export function buildPortalSnapshot(input: {
  school: SchoolProfile;
  student: StudentRecord;
  payments: PaymentRecord[];
}): PortalSnapshot {
  const current: PortalPayment[] = [];
  const earlier: PortalPayment[] = [];
  let paid = 0;

  for (const payment of input.payments) {
    if (payment.studentId !== input.student.id) continue;
    if (payment.status !== "recorded") continue;
    const row = toPortalPayment(payment);
    if (payment.term === input.school.term && payment.academicYear === input.school.academicYear) {
      current.push(row);
      paid = roundMoney(paid + payment.amount);
    } else {
      earlier.push(row);
    }
  }

  current.sort(byNewest);
  earlier.sort(byNewest);
  const amountPaid = roundMoney(paid);
  const balance = roundMoney(input.student.termFee - amountPaid);

  return {
    schoolName: input.school.name,
    schoolMotto: input.school.motto,
    schoolPhone: input.school.phone,
    studentName: studentName(input.student),
    className: input.student.className,
    term: input.school.term,
    academicYear: input.school.academicYear,
    termFee: input.student.termFee,
    amountPaid,
    balance,
    status: feeStatus(input.student.termFee, amountPaid),
    payRef: input.student.portalPayRef ?? "",
    momoNumber: input.school.momoNumber ?? "",
    momoMerchantName: input.school.momoMerchantName ?? "",
    payments: current,
    earlierPayments: earlier,
  };
}

export function portalSnapshotLeaksPrivateData(snapshot: unknown): boolean {
  const text = JSON.stringify(snapshot).toLowerCase();
  return (
    text.includes("parent_phone") ||
    text.includes("parentphone") ||
    text.includes("parent_email") ||
    text.includes("parentemail") ||
    text.includes("parent_name") ||
    text.includes("parentname")
  );
}

export function parsePortalSnapshot(value: unknown): PortalSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const status = row.status === "paid" || row.status === "partial" || row.status === "owing" ? row.status : null;
  if (!status) return null;
  if (typeof row.schoolName !== "string" || typeof row.studentName !== "string") return null;
  return {
    schoolName: row.schoolName,
    schoolMotto: asString(row.schoolMotto),
    schoolPhone: asString(row.schoolPhone),
    studentName: row.studentName,
    className: asString(row.className),
    term: asString(row.term),
    academicYear: asString(row.academicYear),
    termFee: asMoney(row.termFee),
    amountPaid: asMoney(row.amountPaid),
    balance: asMoney(row.balance),
    status,
    payRef: asString(row.payRef),
    momoNumber: asString(row.momoNumber),
    momoMerchantName: asString(row.momoMerchantName),
    payments: asPayments(row.payments),
    earlierPayments: asPayments(row.earlierPayments),
  };
}

export function findPortalPayment(snapshot: PortalSnapshot, paymentId: string): PortalPayment | null {
  return [...snapshot.payments, ...snapshot.earlierPayments].find((payment) => payment.id === paymentId) ?? null;
}

export function validatePortalPayAmount(balance: number, requested: unknown): number {
  const amount = typeof requested === "number" ? requested : Number(requested);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Enter an amount greater than zero.");
  }
  const rounded = roundMoney(amount);
  if (balance <= 0.001) {
    throw new Error("This term is already paid in full.");
  }
  if (rounded > balance + 0.001) {
    throw new Error("That amount is higher than the outstanding balance.");
  }
  return rounded;
}

export function momoFallback(snapshot: PortalSnapshot, amount: number, reason = "Pay by Mobile Money or cash."): {
  momoNumber: string;
  momoMerchantName: string;
  payRef: string;
  amount: number;
  schoolName: string;
  missingMomoDetails: boolean;
  cashNote: string;
  reason: string;
} {
  const momoNumber = snapshot.momoNumber.trim();
  const momoMerchantName = snapshot.momoMerchantName.trim() || snapshot.schoolName;
  return {
    momoNumber,
    momoMerchantName,
    payRef: snapshot.payRef,
    amount,
    schoolName: snapshot.schoolName,
    missingMomoDetails: !momoNumber,
    cashNote: `Or pay cash at ${snapshot.schoolName} and ask for a receipt.`,
    reason,
  };
}

function toPortalPayment(payment: PaymentRecord): PortalPayment {
  return {
    id: payment.id,
    receiptNo: receiptNumber(payment.id),
    amount: payment.amount,
    method: payment.method,
    paidOn: payment.paidOn,
    txnId: payment.txnId,
    term: payment.term,
    academicYear: payment.academicYear,
  };
}

function asPayments(value: unknown): PortalPayment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = asString(row.id);
    if (!id) return [];
    return [{
      id,
      receiptNo: asString(row.receipt_no) || asString(row.receiptNo) || receiptNumber(id),
      amount: asMoney(row.amount),
      method: asString(row.method),
      paidOn: asString(row.paid_on) || asString(row.paidOn),
      txnId: asString(row.txn_id) || asString(row.txnId),
      term: asString(row.term),
      academicYear: asString(row.academic_year) || asString(row.academicYear),
    }];
  });
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asMoney(value: unknown): number {
  const amount = typeof value === "number" ? value : Number(value);
  return Number.isFinite(amount) ? roundMoney(amount) : 0;
}

function byNewest(a: PortalPayment, b: PortalPayment): number {
  return b.paidOn.localeCompare(a.paidOn) || b.id.localeCompare(a.id);
}
