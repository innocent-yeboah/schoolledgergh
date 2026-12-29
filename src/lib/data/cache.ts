import { normalizePayment, normalizeStudent } from "@/lib/domain";
import type { LedgerSnapshot } from "@/lib/types";

const PREFIX = "slgh.cache.v1.";
const LAST_USER = "slgh.cache.last-user";

export type LedgerStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

export type LedgerStoragePair = {
  local?: LedgerStorage | null;
  session?: LedgerStorage | null;
};

export function isOfflineLedgerKey(key: string): boolean {
  return key.startsWith("slgh.cache.");
}

export function writeLedgerCache(userId: string, snapshot: LedgerSnapshot): void {
  localStorage.setItem(`${PREFIX}${userId}`, JSON.stringify(snapshot));
  localStorage.setItem(LAST_USER, userId);
}

export function readLastLedgerCache(): { userId: string; snapshot: LedgerSnapshot } | null {
  const userId = localStorage.getItem(LAST_USER);
  if (!userId) return null;
  const snapshot = readLedgerCache(userId);
  return snapshot ? { userId, snapshot } : null;
}

export function readLedgerCache(userId: string): LedgerSnapshot | null {
  try {
    const raw = localStorage.getItem(`${PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LedgerSnapshot;
    if (!parsed || !Array.isArray(parsed.students) || !Array.isArray(parsed.payments)) return null;
    return {
      school: parsed.school
        ? {
            ...parsed.school,
            momoNumber: parsed.school.momoNumber ?? "",
            momoMerchantName: parsed.school.momoMerchantName ?? "",
          }
        : null,
      students: parsed.students.map(normalizeStudent),
      payments: parsed.payments.map(normalizePayment),
      feeding: Array.isArray(parsed.feeding) ? parsed.feeding : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return null;
  }
}

/** Drop every SchoolLedger offline ledger key. Other local keys stay. */
export function clearOfflineLedgerStorage(targets?: LedgerStoragePair): void {
  const local = targets ? targets.local : browserStorage("localStorage");
  const session = targets ? targets.session : browserStorage("sessionStorage");
  if (local) purgeLedgerKeys(local);
  if (session) purgeLedgerKeys(session);
}

/**
 * Before a school ledger is loaded, remove another user's cached copy.
 * The same user's cache stays, so an offline reload can still show it.
 */
export function prepareLedgerCacheForUser(userId: string, targets?: LedgerStoragePair): void {
  const local = targets ? targets.local : browserStorage("localStorage");
  if (!local || !userId) return;
  const last = local.getItem(LAST_USER);
  if ((last && last !== userId) || hasOtherUserSnapshot(local, userId)) {
    clearOfflineLedgerStorage(targets ?? { local, session: browserStorage("sessionStorage") });
  }
}

function hasOtherUserSnapshot(storage: LedgerStorage, userId: string): boolean {
  const own = `${PREFIX}${userId}`;
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key && key.startsWith(PREFIX) && key !== own) return true;
  }
  return false;
}

function purgeLedgerKeys(storage: LedgerStorage): void {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key && isOfflineLedgerKey(key)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

function browserStorage(name: "localStorage" | "sessionStorage"): LedgerStorage | null {
  try {
    const storage = globalThis[name];
    return storage ?? null;
  } catch {
    return null;
  }
}
