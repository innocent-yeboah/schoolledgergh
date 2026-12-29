import { feeForClass } from "@/lib/domain";
import { toGhLocal } from "@/lib/phone";
import { mapClassName, type AppClass } from "@/lib/students/classes";
import { cellAt, splitStudentName, type ParsedStudentSheet } from "@/lib/students/parse";
import type { StudentColumnMapping } from "@/lib/students/columns";
import type { SchoolProfile, StudentRecord } from "@/lib/types";

export type StudentImportIssue =
  | "missing_name"
  | "missing_parent"
  | "unknown_class"
  | "bad_phone"
  | "duplicate_file"
  | "duplicate_roll";

export type StudentImportPreviewRow = {
  rowNumber: number;
  firstName: string;
  lastName: string;
  className: string;
  mappedClass: AppClass | null;
  gender: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
  termFee: number | null;
  issues: StudentImportIssue[];
  skip: boolean;
};

export type StudentImportPreview = {
  rows: StudentImportPreviewRow[];
  readyCount: number;
  issueCount: number;
};

export function studentMatchKey(firstName: string, lastName: string, className: string, phone: string): string {
  const local = toGhLocal(phone) ?? phone.replace(/\D/g, "");
  return `${firstName.trim().toLowerCase()}|${lastName.trim().toLowerCase()}|${className.trim()}|${local}`;
}

export function previewStudentImport(
  parsed: ParsedStudentSheet,
  school: SchoolProfile,
  existing: StudentRecord[],
  classOverrides: Record<string, AppClass> = {},
  mapping: StudentColumnMapping = parsed.mapping,
): StudentImportPreview {
  const rollKeys = new Set(
    existing.map((student) => studentMatchKey(student.firstName, student.lastName, student.className, student.parentPhone)),
  );
  const seen = new Set<string>();
  const rows: StudentImportPreviewRow[] = parsed.rows.map((raw, index) => {
    const fullName = cellAt(raw, mapping.fullName);
    const split = splitStudentName(fullName);
    const firstName = cellAt(raw, mapping.firstName) || split.firstName;
    const lastName = cellAt(raw, mapping.lastName) || split.lastName;
    const className = cellAt(raw, mapping.className);
    const mappedClass = mapClassName(className, classOverrides);
    const parentName = cellAt(raw, mapping.parentName);
    const parentPhoneRaw = cellAt(raw, mapping.parentPhone);
    const parentPhone = toGhLocal(parentPhoneRaw) ?? parentPhoneRaw;
    const parentEmail = cellAt(raw, mapping.parentEmail);
    const gender = cellAt(raw, mapping.gender);
    const feeRaw = cellAt(raw, mapping.termFee);
    const parsedFee = feeRaw ? Number(feeRaw.replace(/,/g, "")) : null;
    const issues: StudentImportIssue[] = [];
    if (!firstName.trim() || !lastName.trim()) issues.push("missing_name");
    if (!parentName.trim()) issues.push("missing_parent");
    if (!mappedClass) issues.push("unknown_class");
    if (!toGhLocal(parentPhoneRaw)) issues.push("bad_phone");
    const key = mappedClass ? studentMatchKey(firstName, lastName, mappedClass, parentPhoneRaw) : "";
    if (key && seen.has(key)) issues.push("duplicate_file");
    if (key && rollKeys.has(key)) issues.push("duplicate_roll");
    if (key) seen.add(key);
    let termFee: number | null = parsedFee != null && Number.isFinite(parsedFee) ? parsedFee : null;
    if (termFee == null && mappedClass) {
      try {
        termFee = feeForClass(school, mappedClass, null);
      } catch {
        termFee = null;
      }
    }
    return {
      rowNumber: index + 2,
      firstName,
      lastName,
      className,
      mappedClass,
      gender,
      parentName,
      parentPhone,
      parentEmail,
      termFee,
      issues,
      skip: issues.length > 0,
    };
  });
  return {
    rows,
    readyCount: rows.filter((row) => !row.skip).length,
    issueCount: rows.filter((row) => row.issues.length > 0).length,
  };
}

export function issueLabel(issue: StudentImportIssue): string {
  if (issue === "missing_name") return "Missing student name";
  if (issue === "missing_parent") return "Missing parent name";
  if (issue === "unknown_class") return "Unknown class";
  if (issue === "bad_phone") return "Phone is not a Ghanaian number";
  if (issue === "duplicate_file") return "Repeated in this file";
  return "Already on the roll";
}
