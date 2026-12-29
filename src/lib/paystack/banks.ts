import { paystackMode, readPaystackEnv, type PaystackEnv } from "@/lib/paystack/adapter";
import { ONLINE_PAYMENTS_NOT_CONFIGURED } from "@/lib/paystack/payout";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type GhanaBank = {
  name: string;
  code: string;
};

const EXCLUDED_BANK_CODES = new Set(["010100"]); // Bank of Ghana is not a settlement destination.

export async function listGhanaSettlementBanks(
  env: PaystackEnv = readPaystackEnv(),
  fetchImpl: FetchLike = fetch,
): Promise<{ ok: true; banks: GhanaBank[] } | { ok: false; error: string }> {
  const mode = paystackMode(env);
  if (mode === "missing" || mode === "blocked") {
    return { ok: false, error: ONLINE_PAYMENTS_NOT_CONFIGURED };
  }
  const secret = env.PAYSTACK_SECRET_KEY?.trim() ?? "";
  try {
    const banks: GhanaBank[] = [];
    let page = 1;
    for (;;) {
      const url = new URL("https://api.paystack.co/bank");
      url.searchParams.set("country", "ghana");
      url.searchParams.set("currency", "GHS");
      url.searchParams.set("type", "ghipss");
      url.searchParams.set("perPage", "100");
      url.searchParams.set("page", String(page));
      const response = await fetchImpl(url.toString(), {
        headers: secret ? { Authorization: `Bearer ${secret}` } : undefined,
      });
      const body = await readJson(response);
      if (!response.ok || boolField(body, "status") === false) {
        return { ok: false, error: textField(body, "message") ?? `Paystack returned ${response.status} for the Ghana bank list.` };
      }
      const rows = Array.isArray((body as { data?: unknown }).data) ? ((body as { data: unknown[] }).data) : [];
      for (const row of rows) {
        const bank = asBank(row);
        if (bank) banks.push(bank);
      }
      const meta = (body as { meta?: { pageCount?: unknown; page?: unknown } }).meta;
      const pageCount = typeof meta?.pageCount === "number" ? meta.pageCount : 1;
      if (page >= pageCount || rows.length === 0) break;
      page += 1;
      if (page > 20) break;
    }
    banks.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, banks };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paystack could not be reached.";
    return { ok: false, error: message };
  }
}

export async function resolveGhanaAccount(input: {
  accountNumber: string;
  bankCode: string;
  env?: PaystackEnv;
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; accountName: string; accountNumber: string } | { ok: false; error: string }> {
  const env = input.env ?? readPaystackEnv();
  const mode = paystackMode(env);
  if (mode === "missing" || mode === "blocked") {
    return { ok: false, error: ONLINE_PAYMENTS_NOT_CONFIGURED };
  }
  const secret = env.PAYSTACK_SECRET_KEY?.trim() ?? "";
  const fetchImpl = input.fetchImpl ?? fetch;
  const url = new URL("https://api.paystack.co/bank/resolve");
  url.searchParams.set("account_number", input.accountNumber);
  url.searchParams.set("bank_code", input.bankCode);
  try {
    const response = await fetchImpl(url.toString(), {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const body = await readJson(response);
    const data = body && typeof body === "object" && "data" in body ? (body as { data?: unknown }).data : null;
    const accountName = data && typeof data === "object" ? textField(data, "account_name") : null;
    if (!response.ok || boolField(body, "status") === false || !accountName) {
      return { ok: false, error: textField(body, "message") ?? "Paystack could not resolve that account name." };
    }
    return {
      ok: true,
      accountName,
      accountNumber: (data && typeof data === "object" ? textField(data, "account_number") : null) || input.accountNumber,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paystack could not be reached.";
    return { ok: false, error: message };
  }
}

function asBank(value: unknown): GhanaBank | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  const code = typeof row.code === "string" ? row.code.trim() : "";
  const type = typeof row.type === "string" ? row.type : "";
  const country = typeof row.country === "string" ? row.country : "";
  const active = row.active !== false;
  const deleted = row.is_deleted === true;
  const supportsTransfer = row.supports_transfer !== false;
  if (!name || !code || !active || deleted || !supportsTransfer) return null;
  if (type && type !== "ghipss") return null;
  if (country && country.toLowerCase() !== "ghana") return null;
  if (EXCLUDED_BANK_CODES.has(code)) return null;
  return { name, code };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function textField(body: unknown, key: string): string | null {
  if (!body || typeof body !== "object" || !(key in body)) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function boolField(body: unknown, key: string): boolean | null {
  if (!body || typeof body !== "object" || !(key in body)) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "boolean" ? value : null;
}
