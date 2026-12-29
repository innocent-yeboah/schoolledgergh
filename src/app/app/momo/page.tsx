"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Card, EmptyState, Field, SelectInput } from "@/components/ui";
import { useLedger } from "@/context/ledger";
import { studentName } from "@/lib/domain";
import { formatCedis, formatDate, formatWhen } from "@/lib/format";
import { reviewCredits, type ReviewRow } from "@/lib/momo/match";
import { COLUMN_ROLES, parseStatementCsv, type ColumnMapping, type ColumnRole, type ParsedStatement } from "@/lib/momo/parse";
import { assertStatementFile, sanitizeFileName } from "@/lib/momo/limits";
import type { ImportDecision, StatementImportRecord } from "@/lib/momo/types";
import { SAMPLE_MTN_STATEMENT } from "@/lib/momo/sample";

type RowChoice = {
  action: "post" | "skip";
  studentId: string;
};

const ROLE_LABELS: Record<ColumnRole, string> = {
  date: "Date",
  txnId: "Transaction ID",
  narration: "Details / reference",
  amount: "Amount",
  credit: "Credit / paid in",
  debit: "Debit / withdrawn",
  type: "Type",
  from: "From / phone",
  name: "Payer name",
  status: "Status",
  reference: "Reference",
};

export default function MomoReconcilePage() {
  const ledger = useLedger();
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [choices, setChoices] = useState<Record<string, RowChoice>>({});
  const [imports, setImports] = useState<StatementImportRecord[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [csvText, setCsvText] = useState("");

  useEffect(() => {
    void ledger.listMomoImports().then(setImports).catch(() => setImports([]));
  }, [ledger]);

  const rows = useMemo(() => {
    if (!parsed?.mappingComplete) return [];
    return reviewCredits(parsed.credits, ledger.students, ledger.payments);
  }, [ledger.payments, ledger.students, parsed]);

  function applyParsed(text: string, name: string, nextMapping?: ColumnMapping) {
    const result = parseStatementCsv(text, nextMapping);
    setParsed(result);
    setMapping(result.mapping);
    setFileName(sanitizeFileName(name));
    setCsvText(text);
    const reviewed = result.mappingComplete ? reviewCredits(result.credits, ledger.students, ledger.payments) : [];
    const nextChoices: Record<string, RowChoice> = {};
    for (const row of reviewed) {
      nextChoices[row.txnId] = {
        action: row.alreadyRecorded || !row.suggestion.studentId ? "skip" : "post",
        studentId: row.suggestion.studentId ?? "",
      };
    }
    setChoices(nextChoices);
  }

  async function onFile(file: File | undefined) {
    setError("");
    if (!file) return;
    try {
      assertStatementFile(file);
      const text = await file.text();
      applyParsed(text, file.name);
    } catch (caught) {
      setParsed(null);
      setError(caught instanceof Error ? caught.message : "The statement could not be read.");
    }
  }

  if (!ledger.canWrite) {
    return (
      <Card title="Import MoMo statement">
        <p className="text-sm text-ink-700">This login can view payments, but cannot import a MoMo statement.</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <Card title="Import MoMo statement">
        <p className="mb-3 text-sm text-ink-700">
          Upload a CSV from MTN MoMo. Telecel Cash and AirtelTigo Money files work when the columns can be mapped. Only incoming credits are matched. Debits stay out of the fee ledger.
        </p>
        <Field label="Statement CSV">
          <input
            type="file"
            accept=".csv,text/csv"
            className="block w-full text-sm"
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
        </Field>
        {ledger.mode === "demo" ? (
          <Button
            type="button"
            variant="ghost"
            className="mb-3 w-full"
            onClick={() => applyParsed(SAMPLE_MTN_STATEMENT, "mtn-sample.csv")}
          >
            Load sample MTN statement
          </Button>
        ) : null}
        {error ? <p role="alert" className="text-sm font-semibold text-clay-700">{error}</p> : null}
        {fileName ? <p className="text-sm text-ink-400">{fileName}</p> : null}
      </Card>

      {parsed && !parsed.mappingComplete ? (
        <Card title="Fix column mapping">
          <p className="mb-3 text-sm">Auto-detect could not find the date, transaction ID, and amount columns. Match each field to a column from the file.</p>
          <div className="grid gap-2">
            {COLUMN_ROLES.map((role) => (
              <Field key={role} label={ROLE_LABELS[role]}>
                <SelectInput
                  value={mapping[role] ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    setMapping((current) => ({ ...current, [role]: value === "" ? undefined : Number(value) }));
                  }}
                >
                  <option value="">Not in this file</option>
                  {parsed.headers.map((header, index) => (
                    <option key={`${header}-${index}`} value={index}>{header || `Column ${index + 1}`}</option>
                  ))}
                </SelectInput>
              </Field>
            ))}
          </div>
          <Button
            type="button"
            className="w-full"
            onClick={() => {
              try {
                applyParsed(csvText, fileName, mapping);
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : "The mapping did not produce payments.");
              }
            }}
          >
            Apply mapping
          </Button>
        </Card>
      ) : null}

      {parsed?.mappingComplete ? (
        <Card title="Review incoming payments">
          <p className="mb-3 text-sm text-ink-700">
            {parsed.credits.length} incoming credit{parsed.credits.length === 1 ? "" : "s"}. {parsed.skippedDebits} debit{parsed.skippedDebits === 1 ? "" : "s"} ignored.
            Confirm, change the student, or skip each row. Payments post to {ledger.school?.term} {ledger.school?.academicYear}.
          </p>
          {parsed.issues.length ? (
            <ul className="mb-3 list-disc pl-5 text-sm text-clay-700">
              {parsed.issues.slice(0, 6).map((issue) => <li key={`${issue.rowNumber}-${issue.message}`}>Row {issue.rowNumber}: {issue.message}</li>)}
            </ul>
          ) : null}
          {rows.length ? rows.map((row) => (
            <ReviewCard
              key={row.txnId}
              row={row}
              choice={choices[row.txnId] ?? { action: "skip", studentId: "" }}
              onChange={(choice) => setChoices((current) => ({ ...current, [row.txnId]: choice }))}
            />
          )) : <EmptyState title="No incoming credits" body="This file only had debits, fees, or rows that could not be read." />}
          <Button
            type="button"
            className="mt-3 w-full"
            disabled={pending || !rows.length}
            onClick={async () => {
              setPending(true);
              setError("");
              try {
                const decisions: ImportDecision[] = rows.map((row) => {
                  const choice = choices[row.txnId] ?? { action: "skip" as const, studentId: "" };
                  return {
                    txnId: row.txnId,
                    amount: row.amount,
                    paidOn: row.paidOn,
                    narration: row.narration,
                    payerPhone: row.payerPhone,
                    studentId: choice.studentId || null,
                    action: row.alreadyRecorded ? "skip" : choice.action,
                    confidence: row.suggestion.confidence,
                    reason: row.alreadyRecorded ? "Already recorded" : row.suggestion.reason,
                  };
                });
                const result = await ledger.postMomoImport({
                  fileName: fileName || "statement.csv",
                  provider: parsed.provider,
                  decisions,
                });
                setImports(await ledger.listMomoImports());
                if (result.errors.length) setError(result.errors[0]);
                applyParsed(csvText, fileName, mapping);
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : "The import was not posted.");
              } finally {
                setPending(false);
              }
            }}
          >
            {pending ? "Posting…" : "Post confirmed payments"}
          </Button>
        </Card>
      ) : null}

      <Card title="Import history">
        {imports.length ? (
          <ul className="divide-y divide-mint-100">
            {imports.map((item) => (
              <li key={item.id} className="py-3">
                <p className="font-semibold">{item.fileName}</p>
                <p className="text-sm text-ink-400">{formatWhen(item.createdAt)} · {item.provider}</p>
                <p className="text-sm">Matched {item.matchedCount} · Posted {item.postedCount} · Skipped {item.skippedCount} · Already recorded {item.alreadyRecordedCount}</p>
              </li>
            ))}
          </ul>
        ) : <EmptyState title="No imports yet" body="Each upload is kept here with the counts for this school." />}
      </Card>
    </div>
  );
}

function ReviewCard({
  row,
  choice,
  onChange,
}: {
  row: ReviewRow;
  choice: RowChoice;
  onChange: (choice: RowChoice) => void;
}) {
  const ledger = useLedger();
  const tone = row.alreadyRecorded
    ? "bg-mint-100 text-forest-900"
    : row.suggestion.confidence === "high"
      ? "bg-mint-200 text-forest-900"
      : row.suggestion.confidence === "medium"
        ? "bg-gold-100 text-gold-600"
        : "bg-clay-100 text-clay-700";
  return (
    <article className="mb-3 rounded-2xl border border-mint-200 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{formatCedis(row.amount)}</p>
          <p className="text-sm text-ink-400">{formatDate(row.paidOn)} · {row.txnId}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold ${tone}`}>
          {row.alreadyRecorded ? "Already recorded" : row.suggestion.confidence}
        </span>
      </div>
      <p className="mt-2 text-sm">{row.narration || "No reference"}</p>
      {row.payerPhone ? <p className="font-mono text-xs text-ink-400">{row.payerPhone}</p> : null}
      <p className="mt-2 text-sm text-ink-700">{row.alreadyRecorded ? `Already recorded${row.recordedStudentName ? ` for ${row.recordedStudentName}` : ""}.` : row.suggestion.reason}</p>
      {row.alreadyRecorded ? null : (
        <div className="mt-3 grid gap-2">
          <Field label="Student">
            <SelectInput
              value={choice.studentId}
              onChange={(event) => onChange({ action: event.target.value ? "post" : "skip", studentId: event.target.value })}
            >
              <option value="">No student</option>
              {ledger.students.filter((student) => !student.archivedAt).map((student) => (
                <option key={student.id} value={student.id}>
                  {studentName(student)} ({student.className}) owes {formatCedis(student.balance)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant={choice.action === "post" ? "primary" : "ghost"} onClick={() => onChange({ ...choice, action: "post" })} disabled={!choice.studentId}>
              Confirm
            </Button>
            <Button type="button" variant={choice.action === "skip" ? "primary" : "ghost"} onClick={() => onChange({ ...choice, action: "skip" })}>
              Skip
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}
