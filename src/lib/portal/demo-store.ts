import { buildPortalSnapshot } from "@/lib/portal/snapshot";
import type { PortalSnapshot } from "@/lib/portal/types";
import type { LedgerSnapshot } from "@/lib/types";

const KEY = "slgh.demo.portal.v1";

type DemoPortalStore = Record<string, { studentId: string; revoked?: boolean }>;

export function saveDemoPortalToken(token: string, studentId: string): void {
  const store = readStore();
  for (const [existing, row] of Object.entries(store)) {
    if (row.studentId === studentId) store[existing] = { ...row, revoked: true };
  }
  store[token] = { studentId };
  localStorage.setItem(KEY, JSON.stringify(store));
}

export function revokeDemoPortalStudent(studentId: string): void {
  const store = readStore();
  for (const [token, row] of Object.entries(store)) {
    if (row.studentId === studentId) store[token] = { ...row, revoked: true };
  }
  localStorage.setItem(KEY, JSON.stringify(store));
}

export function demoPortalSnapshot(token: string, ledger: LedgerSnapshot): PortalSnapshot | null {
  if (!ledger.school) return null;
  const row = readStore()[token];
  if (!row || row.revoked) return null;
  const student = ledger.students.find((item) => item.id === row.studentId);
  if (!student || student.archivedAt) return null;
  return buildPortalSnapshot({ school: ledger.school, student, payments: ledger.payments });
}

export function createDemoPortalToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  bytes.forEach((value) => {
    binary += String.fromCharCode(value);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function readStore(): DemoPortalStore {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "{}") as DemoPortalStore;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
