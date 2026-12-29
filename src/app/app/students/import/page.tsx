"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Button, Card, Field, SelectInput } from "@/components/ui";
import { useLedger } from "@/context/ledger";
import { CLASSES } from "@/lib/domain";
import { downloadCsv } from "@/lib/csv";
import { STUDENT_COLUMN_LABELS, STUDENT_COLUMN_ROLES, mappingIsComplete, type StudentColumnMapping, type StudentColumnRole } from "@/lib/students/columns";
import { unmatchedClassNames, type AppClass } from "@/lib/students/classes";
import { assertStudentImportFile, sanitizeImportFileName } from "@/lib/students/limits";
import { parseStudentCsv, parseStudentTable, type ParsedStudentSheet } from "@/lib/students/parse";
import { issueLabel, previewStudentImport, type StudentImportPreviewRow } from "@/lib/students/preview";
import { SAMPLE_STUDENT_IMPORT_CSV, STUDENT_IMPORT_TEMPLATE_HEADERS } from "@/lib/students/sample";

export default function StudentImportPage() {
  const ledger = useLedger();
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<ParsedStudentSheet | null>(null);
  const [mapping, setMapping] = useState<StudentColumnMapping>({});
  const [classOverrides, setClassOverrides] = useState<Record<string, AppClass>>({});
  const [rows, setRows] = useState<StudentImportPreviewRow[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [csvText, setCsvText] = useState("");

  const unknownClasses = useMemo(() => {
    if (!parsed) return [];
    const values = parsed.rows.map((row) => row[mapping.className ?? -1] ?? "");
    return unmatchedClassNames(values, classOverrides);
  }, [classOverrides, mapping.className, parsed]);

  function applyTable(table: string[][], name: string, nextMapping?: StudentColumnMapping, text = "") {
    if (!ledger.school) return;
    const result = parseStudentTable(table, nextMapping);
    setParsed(result);
    setMapping(result.mapping);
    setFileName(sanitizeImportFileName(name));
    setCsvText(text);
    if (mappingIsComplete(result.mapping)) {
      const preview = previewStudentImport(result, ledger.school, ledger.students, classOverrides, result.mapping);
      setRows(preview.rows);
    } else {
      setRows([]);
    }
  }

  async function onFile(file: File | undefined) {
    setError("");
    if (!file) return;
    try {
      assertStudentImportFile(file);
      if (/\.xlsx$/i.test(file.name)) {
        if (ledger.mode === "demo") {
          throw new Error("In the demo, save the Excel sheet as CSV first. Live schools can upload .xlsx.");
        }
        const form = new FormData();
        form.set("file", file);
        const response = await fetch("/api/students/sheet", { method: "POST", body: form });
        const body = (await response.json()) as { error?: string; table?: string[][] };
        if (!response.ok || !body.table) throw new Error(body.error || "The Excel file could not be read.");
        applyTable(body.table, file.name);
        return;
      }
      const text = await file.text();
      const parsedCsv = parseStudentCsv(text);
      applyTable([parsedCsv.headers, ...parsedCsv.rows], file.name, undefined, text);
    } catch (caught) {
      setParsed(null);
      setRows([]);
      setError(caught instanceof Error ? caught.message : "The file could not be read.");
    }
  }

  function remap(role: StudentColumnRole, value: string) {
    if (!parsed || !ledger.school) return;
    const next = { ...mapping, [role]: value === "" ? undefined : Number(value) };
    setMapping(next);
    if (csvText) applyTable([parsed.headers, ...parsed.rows], fileName, next, csvText);
    else applyTable([parsed.headers, ...parsed.rows], fileName, next);
  }

  function refreshPreview(nextOverrides = classOverrides, nextRows = rows) {
    if (!parsed || !ledger.school) return;
    const preview = previewStudentImport({ ...parsed, mapping }, ledger.school, ledger.students, nextOverrides, mapping);
    setRows(preview.rows.map((row, index) => ({ ...row, skip: nextRows[index]?.skip ?? row.skip, firstName: nextRows[index]?.firstName ?? row.firstName, lastName: nextRows[index]?.lastName ?? row.lastName, parentName: nextRows[index]?.parentName ?? row.parentName, parentPhone: nextRows[index]?.parentPhone ?? row.parentPhone })));
  }

  if (!ledger.canWrite) {
    return (
      <Card title="Import students">
        <p className="text-sm text-ink-700">This login can view the roll, but cannot import students.</p>
        <Link href="/app/students" className="mt-3 inline-flex min-h-12 items-center font-semibold text-forest-800">Back to students</Link>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <div>
        <p className="text-sm text-ink-400"><Link href="/app/students" className="font-semibold text-forest-800">Students</Link> · Import</p>
        <h1 className="font-display text-2xl font-semibold">Import students</h1>
        <p className="mt-1 text-sm text-ink-700">Upload the school roll from Excel or CSV. Check every row before anything is saved.</p>
      </div>
      <Card title="1. Download the template">
        <p className="mb-3 text-sm text-ink-700">Use these columns, or keep your own headings. The next step can match Class, P4, JHS 1, and Ghana phone numbers.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => downloadCsv("schoolledger-students-template.csv", [Array.from(STUDENT_IMPORT_TEMPLATE_HEADERS)])}>Download template</Button>
          <Button type="button" variant="ghost" onClick={() => {
            const parsedCsv = parseStudentCsv(SAMPLE_STUDENT_IMPORT_CSV);
            applyTable([parsedCsv.headers, ...parsedCsv.rows], "sample-roll.csv", undefined, SAMPLE_STUDENT_IMPORT_CSV);
          }}>Load sample roll</Button>
        </div>
      </Card>
      <Card title="2. Upload the roll">
        <input
          className="block w-full text-sm"
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="Student list file"
          onChange={(event) => void onFile(event.target.files?.[0])}
        />
        {fileName ? <p className="mt-2 text-sm text-ink-400">{fileName}</p> : null}
        {error ? <p className="mt-2 text-sm text-clay-700">{error}</p> : null}
      </Card>
      {parsed && !mappingIsComplete(mapping) ? (
        <Card title="Match the columns">
          <p className="mb-3 text-sm text-ink-700">The headings were not recognised. Match each required field.</p>
          <div className="grid gap-3">
            {STUDENT_COLUMN_ROLES.map((role) => (
              <Field key={role} label={STUDENT_COLUMN_LABELS[role]}>
                <SelectInput value={mapping[role] ?? ""} onChange={(event) => remap(role, event.target.value)}>
                  <option value="">Not in this file</option>
                  {parsed.headers.map((header, index) => (
                    <option key={`${header}-${index}`} value={index}>{header || `Column ${index + 1}`}</option>
                  ))}
                </SelectInput>
              </Field>
            ))}
          </div>
        </Card>
      ) : null}
      {unknownClasses.length ? (
        <Card title="Match class names">
          <div className="grid gap-3">
            {unknownClasses.map((name) => (
              <Field key={name} label={name}>
                <SelectInput
                  value={classOverrides[name.toLowerCase()] ?? ""}
                  onChange={(event) => {
                    const next = { ...classOverrides, [name.toLowerCase()]: event.target.value as AppClass };
                    setClassOverrides(next);
                    refreshPreview(next);
                  }}
                >
                  <option value="">Choose a class</option>
                  {CLASSES.map((item) => <option key={item}>{item}</option>)}
                </SelectInput>
              </Field>
            ))}
          </div>
        </Card>
      ) : null}
      {rows.length ? (
        <Card title="3. Preview and fix rows">
          <p className="mb-3 text-sm text-ink-700">{rows.filter((row) => !row.skip).length} ready · {rows.filter((row) => row.skip).length} skipped</p>
          <div className="grid gap-3">
            {rows.map((row, index) => (
              <article key={row.rowNumber} className="rounded-2xl border border-mint-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">Row {row.rowNumber}</p>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={row.skip}
                      onChange={(event) => {
                        const next = rows.map((item, i) => (i === index ? { ...item, skip: event.target.checked } : item));
                        setRows(next);
                      }}
                    />
                    Skip
                  </label>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <input className="min-h-12 rounded-xl border border-mint-200 px-3" value={row.firstName} aria-label={`First name row ${row.rowNumber}`} onChange={(event) => setRows(rows.map((item, i) => i === index ? { ...item, firstName: event.target.value } : item))} />
                  <input className="min-h-12 rounded-xl border border-mint-200 px-3" value={row.lastName} aria-label={`Last name row ${row.rowNumber}`} onChange={(event) => setRows(rows.map((item, i) => i === index ? { ...item, lastName: event.target.value } : item))} />
                  <input className="min-h-12 rounded-xl border border-mint-200 px-3" value={row.parentName} aria-label={`Parent name row ${row.rowNumber}`} onChange={(event) => setRows(rows.map((item, i) => i === index ? { ...item, parentName: event.target.value } : item))} />
                  <input className="min-h-12 rounded-xl border border-mint-200 px-3" value={row.parentPhone} aria-label={`Parent phone row ${row.rowNumber}`} onChange={(event) => setRows(rows.map((item, i) => i === index ? { ...item, parentPhone: event.target.value } : item))} />
                </div>
                <p className="mt-2 text-sm text-ink-400">{row.mappedClass || row.className || "No class"} · {row.parentPhone}</p>
                {row.issues.length ? <p className="mt-1 text-sm text-clay-700">{row.issues.map(issueLabel).join(" · ")}</p> : <p className="mt-1 text-sm text-forest-800">Ready to import</p>}
              </article>
            ))}
          </div>
          <Button
            type="button"
            className="mt-4"
            disabled={pending || !rows.some((row) => !row.skip)}
            onClick={async () => {
              setPending(true);
              setError("");
              try {
                await ledger.importStudents({
                  fileName,
                  rows: rows.map((row) => ({
                    firstName: row.firstName,
                    lastName: row.lastName,
                    className: row.mappedClass ?? row.className,
                    gender: row.gender,
                    parentName: row.parentName,
                    parentPhone: row.parentPhone,
                    parentEmail: row.parentEmail,
                    termFee: row.termFee,
                    skip: row.skip,
                  })),
                });
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : "The import failed.");
              } finally {
                setPending(false);
              }
            }}
          >
            {pending ? "Importing…" : "Import ready rows"}
          </Button>
        </Card>
      ) : null}
    </div>
  );
}
