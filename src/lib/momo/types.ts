import type { StatementProvider } from "@/lib/momo/parse";

export type StatementImportRecord = {
  id: string;
  fileName: string;
  provider: StatementProvider;
  rowCount: number;
  matchedCount: number;
  postedCount: number;
  skippedCount: number;
  alreadyRecordedCount: number;
  createdAt: string;
};

export type ImportDecision = {
  txnId: string;
  amount: number;
  paidOn: string;
  narration: string;
  payerPhone: string;
  studentId: string | null;
  action: "post" | "skip";
  confidence: string;
  reason: string;
};

export type ImportPostResult = {
  posted: number;
  skipped: number;
  alreadyRecorded: number;
  errors: string[];
};
