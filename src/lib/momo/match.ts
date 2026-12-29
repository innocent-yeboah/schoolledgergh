import { studentName } from "@/lib/domain";
import { extractPhone } from "@/lib/momo/parse";
import { toGhInternational } from "@/lib/phone";
import type { PaymentRecord, StudentView } from "@/lib/types";
import type { StatementCredit } from "@/lib/momo/parse";

export type MatchConfidence = "high" | "medium" | "low" | "none";

export type MatchSuggestion = {
  studentId: string | null;
  studentName: string;
  confidence: MatchConfidence;
  score: number;
  reason: string;
};

export type ReviewRow = StatementCredit & {
  alreadyRecorded: boolean;
  recordedStudentName: string;
  suggestion: MatchSuggestion;
};

export function recordedTxnIds(payments: PaymentRecord[]): Set<string> {
  return new Set(payments.map((payment) => payment.txnId.trim()).filter(Boolean));
}

export function reviewCredits(
  credits: StatementCredit[],
  students: StudentView[],
  payments: PaymentRecord[],
): ReviewRow[] {
  const recorded = recordedTxnIds(payments);
  const byTxn = new Map(payments.map((payment) => [payment.txnId.trim(), payment]));
  const active = students.filter((student) => !student.archivedAt);
  return credits.map((credit) => {
    const existing = byTxn.get(credit.txnId);
    return {
      ...credit,
      alreadyRecorded: recorded.has(credit.txnId),
      recordedStudentName: existing?.studentName ?? "",
      suggestion: existing
        ? {
            studentId: existing.studentId,
            studentName: existing.studentName,
            confidence: "high",
            score: 100,
            reason: "This transaction ID is already on the ledger.",
          }
        : suggestStudent(credit, active),
    };
  });
}

export function suggestStudent(credit: StatementCredit, students: StudentView[]): MatchSuggestion {
  const scored = students
    .map((student) => scoreStudent(credit, student, students))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best) {
    return { studentId: null, studentName: "", confidence: "none", score: 0, reason: "No student matched the reference, phone, or amount." };
  }
  const runnerUp = scored[1];
  if (runnerUp && best.score - runnerUp.score < 12 && best.score < 80) {
    return {
      studentId: best.student.id,
      studentName: studentName(best.student),
      confidence: "low",
      score: best.score,
      reason: `${best.reasons.join("; ")}. Another student is almost as close: ${studentName(runnerUp.student)}.`,
    };
  }
  return {
    studentId: best.student.id,
    studentName: studentName(best.student),
    confidence: confidenceFor(best.score),
    score: best.score,
    reason: best.reasons.join("; "),
  };
}

function scoreStudent(credit: StatementCredit, student: StudentView, all: StudentView[]) {
  const reasons: string[] = [];
  let score = 0;
  const haystack = normalize(`${credit.narration} ${credit.payerName} ${credit.txnId}`);
  const id = normalize(student.id);
  const fullName = normalize(studentName(student));
  const first = normalize(student.firstName);
  const last = normalize(student.lastName);
  const parent = normalize(student.parentName);
  const className = normalize(student.className);
  const payRef = normalize(student.portalPayRef ?? "");

  if (payRef && haystack.includes(payRef)) {
    score += 90;
    reasons.push(`Reference contains the parent payment reference ${student.portalPayRef}`);
  }
  if (id && haystack.includes(id)) {
    score += 80;
    reasons.push(`Reference contains student ID ${student.id}`);
  }
  if (fullName && haystack.includes(fullName)) {
    score += 50;
    reasons.push(`Reference contains ${studentName(student)}`);
  } else if (first && last && haystack.includes(first) && haystack.includes(last)) {
    score += 40;
    reasons.push(`Reference contains the first and last name`);
  } else if (last && last.length >= 4 && haystack.includes(last) && first && haystack.includes(first.slice(0, 3))) {
    score += 22;
    reasons.push(`Reference looks like ${studentName(student)}`);
  }

  if (parent && parent.length >= 5 && haystack.includes(parent)) {
    score += 25;
    reasons.push(`Reference contains parent ${student.parentName}`);
  }

  const payer = canonicalPhone(credit.payerPhone || extractPhone(credit.narration));
  const parentPhone = canonicalPhone(student.parentPhone);
  if (payer && parentPhone && payer === parentPhone) {
    score += 45;
    reasons.push("Payer phone matches the parent phone on record");
  }

  if (className && haystack.includes(className)) {
    score += 10;
    reasons.push(`Reference mentions ${student.className}`);
  }

  if (student.balance > 0.001 && Math.abs(student.balance - credit.amount) < 0.001) {
    score += 20;
    reasons.push("Amount equals the outstanding balance");
  } else if (Math.abs(student.termFee - credit.amount) < 0.001 && student.paid <= 0.001) {
    score += 10;
    reasons.push("Amount equals the term fee");
  }

  const sameAmount = all.filter((row) => row.balance > 0.001 && Math.abs(row.balance - credit.amount) < 0.001);
  if (sameAmount.length === 1 && sameAmount[0].id === student.id) {
    score += 12;
    reasons.push("Only this student owes that amount");
  }

  return { student, score, reasons };
}

function confidenceFor(score: number): MatchConfidence {
  if (score >= 80) return "high";
  if (score >= 45) return "medium";
  if (score >= 20) return "low";
  return "none";
}

function canonicalPhone(phone: string): string {
  return toGhInternational(phone) ?? "";
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

