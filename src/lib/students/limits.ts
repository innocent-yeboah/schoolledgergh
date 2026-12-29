export const STUDENT_IMPORT_MAX_FILE_BYTES = 2_000_000;
export const STUDENT_IMPORT_MAX_ROWS = 1000;
export const STUDENT_IMPORT_MAX_CELL_CHARS = 200;
export const STUDENT_IMPORT_MAX_FILE_NAME = 240;

export function assertStudentImportFile(file: { name: string; size: number; type?: string }): void {
  const name = file.name.trim();
  if (!name) throw new Error("Choose a student list file.");
  if (name.length > STUDENT_IMPORT_MAX_FILE_NAME) throw new Error("The file name is too long.");
  const csv = /\.csv$/i.test(name);
  const excel = /\.xlsx$/i.test(name);
  if (!csv && !excel) {
    throw new Error("Upload a CSV or Excel .xlsx file. Older .xls files should be saved as .xlsx or CSV first.");
  }
  if (file.size <= 0) throw new Error("That file is empty.");
  if (file.size > STUDENT_IMPORT_MAX_FILE_BYTES) {
    throw new Error("That file is larger than 2 MB. Split the roll and import again.");
  }
}

export function sanitizeImportFileName(name: string): string {
  const trimmed = name.trim().replace(/[/\\]/g, "-").slice(0, STUDENT_IMPORT_MAX_FILE_NAME);
  return trimmed || "students.csv";
}

export function sanitizeImportCell(value: string): string {
  const clipped = value.replace(/^\uFEFF/, "").slice(0, STUDENT_IMPORT_MAX_CELL_CHARS);
  return clipped.replace(/^[=+\-@\t\r]+/, "").trim();
}
