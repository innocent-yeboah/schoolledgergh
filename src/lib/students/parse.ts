import { parseCsv } from "@/lib/momo/csv";
import { detectStudentMapping, mappingIsComplete, type StudentColumnMapping } from "@/lib/students/columns";
import { sanitizeImportCell, STUDENT_IMPORT_MAX_ROWS } from "@/lib/students/limits";

export type ParsedStudentSheet = {
  headers: string[];
  rows: string[][];
  mapping: StudentColumnMapping;
  mappingComplete: boolean;
};

export function parseStudentTable(table: string[][], mappingOverride?: StudentColumnMapping): ParsedStudentSheet {
  if (!table.length) throw new Error("The file has no rows.");
  const headers = table[0].map((cell) => sanitizeImportCell(cell) || cell.trim());
  const rows = table.slice(1).map((row) => row.map((cell) => sanitizeImportCell(cell)));
  if (rows.length > STUDENT_IMPORT_MAX_ROWS) {
    throw new Error(`Import at most ${STUDENT_IMPORT_MAX_ROWS} students at a time.`);
  }
  const mapping = mappingOverride ?? detectStudentMapping(headers);
  return { headers, rows, mapping, mappingComplete: mappingIsComplete(mapping) };
}

export function parseStudentCsv(text: string, mappingOverride?: StudentColumnMapping): ParsedStudentSheet {
  return parseStudentTable(parseCsv(text), mappingOverride);
}

export function splitStudentName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

export function cellAt(row: string[], index: number | undefined): string {
  if (index == null) return "";
  return row[index] ?? "";
}
