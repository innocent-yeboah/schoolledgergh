export const MOMO_MAX_FILE_BYTES = 1_000_000;
export const MOMO_MAX_ROWS = 2_000;
export const MOMO_MAX_CELL_CHARS = 500;
export const MOMO_MAX_FILE_NAME = 240;

export function assertStatementFile(file: { name: string; size: number; type?: string }): void {
  const name = file.name.trim();
  if (!name) throw new Error("Choose a statement file.");
  if (name.length > MOMO_MAX_FILE_NAME) throw new Error("The file name is too long.");
  if (!/\.csv$/i.test(name) && file.type && !/csv|text\/plain|application\/vnd.ms-excel/i.test(file.type)) {
    throw new Error("Upload a CSV statement. PDF files are not supported yet.");
  }
  if (file.size <= 0) throw new Error("That file is empty.");
  if (file.size > MOMO_MAX_FILE_BYTES) {
    throw new Error("That statement is larger than 1 MB. Export a shorter date range and try again.");
  }
}

export function sanitizeFileName(name: string): string {
  const trimmed = name.trim().replace(/[/\\]/g, "-").slice(0, MOMO_MAX_FILE_NAME);
  return trimmed || "statement.csv";
}
