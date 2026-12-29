import { roundMoney } from "@/lib/format";
import { normalizeHeader, parseCsv } from "@/lib/momo/csv";
import { MOMO_MAX_ROWS } from "@/lib/momo/limits";

export const COLUMN_ROLES = [
  "date",
  "txnId",
  "narration",
  "amount",
  "credit",
  "debit",
  "type",
  "from",
  "name",
  "status",
  "reference",
] as const;

export type ColumnRole = (typeof COLUMN_ROLES)[number];

export type ColumnMapping = Partial<Record<ColumnRole, number>>;

export type StatementProvider = "mtn" | "telecel" | "airteltigo" | "unknown";

export type StatementCredit = {
  rowNumber: number;
  txnId: string;
  paidOn: string;
  amount: number;
  narration: string;
  payerPhone: string;
  payerName: string;
  raw: string[];
};

export type ParseIssue = {
  rowNumber: number;
  message: string;
};

export type ParsedStatement = {
  provider: StatementProvider;
  headers: string[];
  mapping: ColumnMapping;
  mappingComplete: boolean;
  credits: StatementCredit[];
  skippedDebits: number;
  skippedOther: number;
  issues: ParseIssue[];
  previewRows: string[][];
};

const ROLE_ALIASES: Record<ColumnRole, string[]> = {
  date: [
    "date",
    "date time",
    "datetime",
    "transaction date",
    "trans date",
    "txn date",
    "completion time",
    "completed at",
    "value date",
    "posted date",
    "when",
  ],
  txnId: [
    "transaction id",
    "txn id",
    "trans id",
    "financial transaction id",
    "receipt no",
    "receipt number",
    "receipt",
    "transaction reference",
    "txn reference",
    "fid",
  ],
  narration: [
    "details",
    "detail",
    "description",
    "narration",
    "narrative",
    "particulars",
    "remarks",
    "what happened",
    "payment type",
  ],
  amount: ["amount", "transaction amount", "value", "money", "gross amount"],
  credit: ["credit", "credits", "paid in", "money in", "credit amount", "deposit", "received"],
  debit: ["debit", "debits", "withdrawn", "money out", "debit amount", "withdrawal"],
  type: ["type", "transaction type", "trans type", "txn type", "payment type"],
  from: [
    "from",
    "to from",
    "from to",
    "msisdn",
    "sender",
    "sender number",
    "payer",
    "payer number",
    "opposite party",
    "counterparty",
    "phone",
    "mobile",
  ],
  name: ["account name", "name", "sender name", "payer name", "customer", "who", "from name"],
  status: ["status", "transaction status", "txn status"],
  reference: ["reference", "external id", "ref", "note", "comment"],
};

const OUTGOING = /\b(cash out|withdrawn|withdrawal|transfer to|payment to|merchant payment|airtime|data bundle|bill|debit|fee|levy|sent to)\b/i;
const INCOMING = /\b(received|transfer from|payment from|credit|deposit|cash in|collection|paid in|momo user)\b/i;
const FAILED = /\b(fail|failed|pending|reversed|declined|cancelled|canceled)\b/i;
const FEE_ROW = /\b(transfer fee|transaction fee|withdrawal fee|e levy|elevy|cash out fee)\b/i;

export function parseStatementCsv(text: string, mappingOverride?: ColumnMapping): ParsedStatement {
  const table = parseCsv(text);
  if (!table.length) throw new Error("That CSV has no rows.");

  const headerIndex = findHeaderRow(table);
  const headers = table[headerIndex] ?? [];
  const detected = detectMapping(headers);
  const mapping = mappingOverride ? { ...detected, ...mappingOverride } : detected;
  const mappingComplete = mappingIsUsable(mapping);
  const provider = detectProvider(text, headers);
  const body = table.slice(headerIndex + 1);
  if (body.length > MOMO_MAX_ROWS) {
    throw new Error(`That statement has more than ${MOMO_MAX_ROWS} rows. Export a shorter date range.`);
  }

  const credits: StatementCredit[] = [];
  const issues: ParseIssue[] = [];
  let skippedDebits = 0;
  let skippedOther = 0;
  const seenTxn = new Set<string>();

  if (!mappingComplete) {
    return {
      provider,
      headers,
      mapping,
      mappingComplete,
      credits,
      skippedDebits,
      skippedOther,
      issues,
      previewRows: body.slice(0, 5),
    };
  }

  body.forEach((raw, offset) => {
    const rowNumber = headerIndex + offset + 2;
    const parsed = readCredit(raw, mapping, rowNumber);
    if (parsed.kind === "debit") {
      skippedDebits += 1;
      return;
    }
    if (parsed.kind === "skip") {
      skippedOther += 1;
      if (parsed.issue) issues.push(parsed.issue);
      return;
    }
    if (seenTxn.has(parsed.credit.txnId)) {
      skippedOther += 1;
      issues.push({ rowNumber, message: `Transaction ${parsed.credit.txnId} appears twice in this file.` });
      return;
    }
    seenTxn.add(parsed.credit.txnId);
    credits.push(parsed.credit);
  });

  return {
    provider,
    headers,
    mapping,
    mappingComplete,
    credits,
    skippedDebits,
    skippedOther,
    issues,
    previewRows: body.slice(0, 5),
  };
}

export function mappingIsUsable(mapping: ColumnMapping): boolean {
  const hasAmount = mapping.amount != null || mapping.credit != null || mapping.debit != null;
  const hasIdentity = mapping.txnId != null || mapping.reference != null;
  return hasAmount && hasIdentity && mapping.date != null;
}

export function detectMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<number>();
  for (const role of COLUMN_ROLES) {
    const index = headers.findIndex((header, column) => !used.has(column) && headerMatches(header, ROLE_ALIASES[role]));
    if (index >= 0) {
      mapping[role] = index;
      used.add(index);
    }
  }
  if (mapping.narration == null && mapping.type != null) mapping.narration = mapping.type;
  if (mapping.txnId == null && mapping.reference != null) mapping.txnId = mapping.reference;
  return mapping;
}

function findHeaderRow(table: string[][]): number {
  let best = 0;
  let bestScore = -1;
  table.slice(0, 12).forEach((row, index) => {
    const score = row.reduce((sum, cell) => sum + (looksLikeHeader(cell) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return bestScore >= 2 ? best : 0;
}

function looksLikeHeader(cell: string): boolean {
  const normalized = normalizeHeader(cell);
  return COLUMN_ROLES.some((role) => headerMatches(normalized, ROLE_ALIASES[role]));
}

function headerMatches(header: string, aliases: string[]): boolean {
  const normalized = normalizeHeader(header);
  return aliases.some((alias) => normalized === alias || normalized.includes(alias));
}

function detectProvider(text: string, headers: string[]): StatementProvider {
  const haystack = `${text.slice(0, 400)} ${headers.join(" ")}`.toLowerCase();
  if (/\btelecel\b|\bvodafone cash\b/.test(haystack)) return "telecel";
  if (/\bairteltigo\b|\bat money\b|\btigo cash\b/.test(haystack)) return "airteltigo";
  if (/\bmtn\b|\bmomo\b|\bmobile money\b/.test(haystack)) return "mtn";
  return "unknown";
}

function readCredit(
  raw: string[],
  mapping: ColumnMapping,
  rowNumber: number,
): { kind: "credit"; credit: StatementCredit } | { kind: "debit" } | { kind: "skip"; issue?: ParseIssue } {
  const cell = (role: ColumnRole) => {
    const index = mapping[role];
    return index == null ? "" : (raw[index] ?? "").trim();
  };

  const status = cell("status");
  if (status && FAILED.test(status) && !/success|complete|completed|ok/i.test(status)) {
    return { kind: "skip", issue: { rowNumber, message: "Skipped a row that is not completed." } };
  }

  const narration = [cell("narration"), cell("type"), cell("reference"), cell("name"), cell("from")]
    .filter(Boolean)
    .join(" · ");
  if (FEE_ROW.test(narration) && !INCOMING.test(narration)) {
    return { kind: "skip" };
  }

  const creditValue = parseAmount(cell("credit"));
  const debitValue = parseAmount(cell("debit"));
  const signedAmount = parseAmount(cell("amount"));

  let amount: number | null = null;
  if (creditValue != null && creditValue > 0 && (debitValue == null || debitValue === 0)) {
    amount = creditValue;
  } else if (debitValue != null && debitValue > 0 && (creditValue == null || creditValue === 0)) {
    return { kind: "debit" };
  } else if (signedAmount != null) {
    if (signedAmount < 0) return { kind: "debit" };
    if (signedAmount === 0) return { kind: "skip" };
    if (OUTGOING.test(`${cell("type")} ${narration}`) && !INCOMING.test(`${cell("type")} ${narration}`)) {
      return { kind: "debit" };
    }
    amount = signedAmount;
  }

  if (amount == null || amount <= 0) return { kind: "skip" };

  const paidOn = parseStatementDate(cell("date"));
  if (!paidOn) {
    return { kind: "skip", issue: { rowNumber, message: "Could not read the payment date." } };
  }

  const txnId = (cell("txnId") || cell("reference")).replace(/\s+/g, "");
  if (!txnId) {
    return { kind: "skip", issue: { rowNumber, message: "Missing transaction ID." } };
  }
  if (txnId.length > 64) {
    return { kind: "skip", issue: { rowNumber, message: "Transaction ID is too long." } };
  }

  const from = cell("from");
  const name = cell("name");
  return {
    kind: "credit",
    credit: {
      rowNumber,
      txnId,
      paidOn,
      amount: roundMoney(amount),
      narration: narration.slice(0, 500),
      payerPhone: extractPhone(`${from} ${narration} ${name}`),
      payerName: name || extractName(from),
      raw,
    },
  };
}

export function parseAmount(value: string): number | null {
  const raw = value.trim();
  if (!raw || raw === "-" || raw === "—") return null;
  const negative = /^\(.*\)$/.test(raw) || raw.startsWith("-") || raw.startsWith("−");
  const withoutCurrency = raw.replace(/gh[₵c]?s?/gi, "").replace(/₵/g, "").replace(/[()]/g, "").trim();
  const digits = withoutCurrency.replace(/[^\d,.-]/g, "");
  const decimalComma = /,\d{1,2}$/.test(digits) && !digits.includes(".");
  const cleaned = (decimalComma ? digits.replace(/\./g, "").replace(",", ".") : digits.replace(/,/g, "")).replace(/^\+/, "");
  if (!cleaned || cleaned === "-" || cleaned === ".") return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount)) return null;
  return negative ? -Math.abs(amount) : amount;
}

export function parseStatementDate(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return validDate(iso[1], iso[2], iso[3]);

  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    if (first > 12) return validDate(year, pad(second), pad(first));
    if (second > 12) return validDate(year, pad(first), pad(second));
    return validDate(year, pad(second), pad(first));
  }

  const named = raw.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (named) {
    const month = monthNumber(named[2]);
    if (!month) return null;
    return validDate(named[3], month, pad(Number(named[1])));
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return validDate(String(parsed.getFullYear()), pad(parsed.getMonth() + 1), pad(parsed.getDate()));
}

export function extractPhone(value: string): string {
  const digits = value.replace(/[^\d+]/g, " ");
  const match = digits.match(/(?:\+?233|0)?\d{9}/);
  if (!match) return "";
  const only = match[0].replace(/\D/g, "");
  if (only.startsWith("233") && only.length === 12) return `0${only.slice(3)}`;
  if (only.length === 9) return `0${only}`;
  if (only.length === 10 && only.startsWith("0")) return only;
  return "";
}

function extractName(value: string): string {
  return value.replace(/\d/g, " ").replace(/[-–]/g, " ").replace(/\s+/g, " ").trim();
}

function validDate(year: string, month: string, day: string): string | null {
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month) || date.getUTCDate() !== Number(day)) {
    return null;
  }
  return iso;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function monthNumber(name: string): string | null {
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const index = months.findIndex((month) => name.toLowerCase().startsWith(month));
  return index >= 0 ? pad(index + 1) : null;
}

export function paymentMethodFor(provider: StatementProvider): string {
  if (provider === "telecel") return "Telecel";
  if (provider === "airteltigo") return "AirtelTigo";
  return "MTN Mobile Money";
}
