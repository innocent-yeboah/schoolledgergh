import { inflateRawSync } from "node:zlib";

type ZipEntry = { name: string; data: Buffer };

function readUInt32(buf: Buffer, offset: number): number {
  return buf.readUInt32LE(offset);
}

function readUInt16(buf: Buffer, offset: number): number {
  return buf.readUInt16LE(offset);
}

function unzip(buffer: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    const signature = readUInt32(buffer, offset);
    if (signature !== 0x04034b50) break;
    const method = readUInt16(buffer, offset + 8);
    const compressedSize = readUInt32(buffer, offset + 18);
    const nameLen = readUInt16(buffer, offset + 26);
    const extraLen = readUInt16(buffer, offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    let data: Buffer;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed);
    else throw new Error("That Excel file uses a compression method this app cannot read. Save it as CSV.");
    entries.push({ name, data });
    offset = dataStart + compressedSize;
  }
  if (!entries.length) throw new Error("That Excel file could not be read. Save it as CSV and try again.");
  return entries;
}

const XML_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (entity, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return entity;
      return String.fromCodePoint(code);
    }
    return XML_ENTITIES[body] ?? entity;
  });
}

function stripXmlTags(value: string): string {
  let current = value;
  let previous = "";
  while (current !== previous) {
    previous = current;
    current = current.replace(/<[^<>]*>/g, "");
  }
  return current.replace(/[<>]/g, "");
}

export function xmlText(xml: string): string {
  return stripXmlTags(decodeXmlEntities(stripXmlTags(xml)));
}

function sharedStrings(xml: string): string[] {
  const values: string[] = [];
  const items = xml.match(/<si[\s\S]*?<\/si>/g) ?? [];
  for (const item of items) {
    const texts = [...item.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => xmlText(match[1] ?? ""));
    values.push(texts.join(""));
  }
  return values;
}

function colIndex(cellRef: string): number {
  const letters = cellRef.replace(/[0-9]/g, "");
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return Math.max(0, index - 1);
}

function sheetRows(xml: string, strings: string[]): string[][] {
  const rows: string[][] = [];
  const rowMatches = xml.match(/<row[\s\S]*?<\/row>/g) ?? [];
  for (const rowXml of rowMatches) {
    const cells: string[] = [];
    const cellMatches = rowXml.match(/<c[\s\S]*?(?:\/>|<\/c>)/g) ?? [];
    for (const cellXml of cellMatches) {
      const ref = /r="([A-Z]+[0-9]+)"/.exec(cellXml)?.[1] ?? "";
      const type = /t="([^"]+)"/.exec(cellXml)?.[1] ?? "";
      const value = /<v[^>]*>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? "";
      const inline = /<is[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/.exec(cellXml)?.[1] ?? "";
      const index = ref ? colIndex(ref) : cells.length;
      while (cells.length < index) cells.push("");
      let text = "";
      if (type === "s") text = strings[Number(value)] ?? "";
      else if (type === "inlineStr") text = xmlText(inline);
      else text = xmlText(value);
      cells[index] = text;
    }
    if (cells.some((cell) => cell.trim())) rows.push(cells);
  }
  return rows;
}

export function parseXlsx(buffer: Buffer): string[][] {
  const entries = unzip(buffer);
  const workbook = entries.find((entry) => entry.name === "xl/workbook.xml" || entry.name.endsWith("/workbook.xml"));
  if (!workbook) throw new Error("That Excel file has no workbook. Save it as CSV.");
  const sheet = entries.find((entry) => /xl\/worksheets\/sheet1\.xml$/i.test(entry.name))
    ?? entries.find((entry) => /worksheets\/sheet1\.xml$/i.test(entry.name));
  if (!sheet) throw new Error("That Excel file has no first sheet. Save it as CSV.");
  const shared = entries.find((entry) => /sharedStrings\.xml$/i.test(entry.name));
  const strings = shared ? sharedStrings(shared.data.toString("utf8")) : [];
  return sheetRows(sheet.data.toString("utf8"), strings);
}

export function looksLikeXlsx(name: string, bytes: Uint8Array): boolean {
  if (/\.xlsx$/i.test(name)) return true;
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}
