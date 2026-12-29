import { MOMO_MAX_CELL_CHARS, MOMO_MAX_ROWS } from "@/lib/momo/limits";

export function detectDelimiter(text: string): "," | ";" | "\t" {
  const sample = text.split(/\r?\n/).slice(0, 12).join("\n");
  const counts = {
    ",": (sample.match(/,/g) ?? []).length,
    ";": (sample.match(/;/g) ?? []).length,
    "\t": (sample.match(/\t/g) ?? []).length,
  };
  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","] && counts["\t"] > counts[";"]) return "\t";
  return ",";
}

export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  const pushCell = () => {
    row.push(cell.slice(0, MOMO_MAX_CELL_CHARS));
    cell = "";
  };
  const pushRow = () => {
    if (row.length === 1 && row[0] === "" && rows.length === 0) {
      row = [];
      return;
    }
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    if (rows.length > MOMO_MAX_ROWS + 20) {
      throw new Error(`That statement has more than ${MOMO_MAX_ROWS} rows. Export a shorter date range.`);
    }
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === delimiter) {
      pushCell();
      continue;
    }
    if (char === "\n") {
      pushCell();
      pushRow();
      continue;
    }
    if (char === "\r") continue;
    cell += char;
  }
  if (quoted) throw new Error("The CSV has an unclosed quote. Export the statement again.");
  if (cell.length || row.length) {
    pushCell();
    pushRow();
  }
  return rows;
}

export function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_./\\-]+/g, " ")
    .replace(/[^a-z0-9 +]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
