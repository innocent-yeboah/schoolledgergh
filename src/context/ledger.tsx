"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { assertAcademicPeriod } from "@/lib/academic";
import { passwordUpdatedFromSearch } from "@/lib/auth/password-reset";
import { clearOfflineLedgerStorage, prepareLedgerCacheForUser, readLastLedgerCache, writeLedgerCache } from "@/lib/data/cache";
import { LiveLedger } from "@/lib/data/live";
import { DemoLedger } from "@/lib/demo/store";
import { buildStudentViews, onActiveRoll, termScope } from "@/lib/domain";
import { paymentMethodFor } from "@/lib/momo/parse";
import type { ImportDecision, ImportPostResult, StatementImportRecord } from "@/lib/momo/types";
import type { StatementProvider } from "@/lib/momo/parse";
import { RouteStatus } from "@/components/route-status";
import { errorMessage, isNetworkError } from "@/lib/format";
import { readAppMode, writeAppMode } from "@/lib/mode";
import { canEditSettings, canManageStaff, canWriteLedger, staffWriteBlock, type SchoolMember, type SchoolRole } from "@/lib/staff/roles";
import { createClient } from "@/lib/supabase/client";
import { publicSupabaseConfig } from "@/lib/supabase/env";
import type { LedgerSnapshot, NewMessageInput, NewPaymentInput, NewSchoolInput, NewStudentInput, PaymentRecord, SchoolProfile } from "@/lib/types";

type Notice = { type: "ok" | "err"; text: string };

type LedgerContextValue = {
  ready: boolean;
  mode: "demo" | "live";
  platformAdmin: boolean;
  usingCache: boolean;
  offline: boolean;
  notice: Notice | null;
  dismissNotice: () => void;
  report: (text: string, type?: Notice["type"]) => void;
  school: SchoolProfile | null;
  role: SchoolRole;
  members: SchoolMember[];
  canWrite: boolean;
  canManageStaff: boolean;
  canEditSettings: boolean;
  students: ReturnType<typeof buildStudentViews>;
  payments: LedgerSnapshot["payments"];
  feeding: LedgerSnapshot["feeding"];
  messages: LedgerSnapshot["messages"];
  refresh: () => Promise<void>;
  createSchool: (input: NewSchoolInput) => Promise<void>;
  saveSchool: (patch: Partial<SchoolProfile>) => Promise<void>;
  addStudent: (input: NewStudentInput) => Promise<void>;
  removeStudent: (id: string) => Promise<void>;
  archiveStudent: (id: string) => Promise<void>;
  restoreStudent: (id: string) => Promise<void>;
  recordPayment: (input: NewPaymentInput) => Promise<PaymentRecord>;
  voidPayment: (paymentId: string, reason: string) => Promise<void>;
  markFeeding: (studentId: string, date: string) => Promise<void>;
  markAllFeeding: (date: string) => Promise<void>;
  logMessage: (input: NewMessageInput) => Promise<void>;
  listMomoImports: () => Promise<StatementImportRecord[]>;
  postMomoImport: (input: {
    fileName: string;
    provider: StatementProvider;
    decisions: ImportDecision[];
  }) => Promise<ImportPostResult>;
  importStudents: (input: { fileName: string; rows: Array<Record<string, unknown>> }) => Promise<{ createdCount: number; skippedCount: number; duplicateCount: number }>;
  setDemoRole: (role: SchoolRole) => void;
  resetDemo: () => void;
  signOut: () => Promise<void>;
};

const LedgerContext = createContext<LedgerContextValue | null>(null);

const emptySnapshot: LedgerSnapshot = { school: null, students: [], payments: [], feeding: [], messages: [] };

export function LedgerProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const demoRef = useRef<DemoLedger | null>(null);
  const liveRef = useRef<LiveLedger | null>(null);
  const [mode, setMode] = useState<"demo" | "live">("live");
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [snapshot, setSnapshot] = useState<LedgerSnapshot>(emptySnapshot);
  const [ready, setReady] = useState(false);
  const [usingCache, setUsingCache] = useState(false);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [role, setRole] = useState<SchoolRole>("owner");
  const [members, setMembers] = useState<SchoolMember[]>([]);

  const notify = useCallback((text: string, type: Notice["type"] = "ok") => {
    setNotice({ type, text });
  }, []);

  useEffect(() => {
    if (notice?.type !== "ok") return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const parsed = passwordUpdatedFromSearch(window.location.search);
    if (!parsed.message) return;
    const timer = window.setTimeout(() => {
      notify(parsed.message ?? "");
      const nextUrl = `${window.location.pathname}${parsed.nextSearch}${window.location.hash}`;
      window.history.replaceState(null, "", nextUrl);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [notify]);

  useEffect(() => {
    const sync = () => setOffline(typeof navigator !== "undefined" && !navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const applyLive = useCallback(async (live: LiveLedger) => {
    const loaded = await live.load();
    setSnapshot(loaded.snapshot);
    setRole(loaded.role);
    setMembers(loaded.members);
    writeLedgerCache(loaded.userId, loaded.snapshot);
    setUsingCache(false);
    setLoadError(null);
  }, []);

  const refresh = useCallback(async () => {
    const appMode = readAppMode();
    const auth = await liveAuth();
    if (appMode === "demo-school" && auth.state !== "signed-in") {
      const demo = demoRef.current ?? new DemoLedger();
      demoRef.current = demo;
      setMode("demo");
      setPlatformAdmin(false);
      setSnapshot(demo.load());
      setRole(demo.role());
      setMembers(demo.members());
      setUsingCache(false);
      setLoadError(null);
      setReady(true);
      return;
    }
    setMode("live");
    void fetch("/api/session/me")
      .then(async (response) => {
        if (!response.ok) {
          setPlatformAdmin(false);
          return;
        }
        const body = (await response.json()) as { admin?: boolean };
        setPlatformAdmin(Boolean(body.admin));
      })
      .catch(() => setPlatformAdmin(false));
    if (auth.state === "signed-out") {
      clearOfflineLedgerStorage();
      setSnapshot(emptySnapshot);
      setUsingCache(false);
      setLoadError("Sign in required.");
      setReady(true);
      router.push("/login");
      router.refresh();
      return;
    }
    if (auth.state === "signed-in") prepareLedgerCacheForUser(auth.userId);
    const live = liveRef.current ?? new LiveLedger();
    liveRef.current = live;
    try {
      await applyLive(live);
    } catch (error) {
      if (isSignInRequired(error)) {
        clearOfflineLedgerStorage();
        setSnapshot(emptySnapshot);
        setUsingCache(false);
        setLoadError("Sign in required.");
        router.push("/login");
        router.refresh();
        return;
      }
      const cached = readLastLedgerCache();
      if (cached && (isNetworkError(error) || (typeof navigator !== "undefined" && !navigator.onLine))) {
        setSnapshot(cached.snapshot);
        setUsingCache(true);
        setLoadError(null);
        notify("You are offline. Showing the last copy saved on this device. Changes will not be stored until you reconnect.", "err");
      } else {
        setLoadError(errorMessage(error));
        notify(errorMessage(error), "err");
      }
    } finally {
      setReady(true);
    }
  }, [applyLive, notify, router]);

  useEffect(() => {
    // Load the ledger once the refresh callback is ready. State updates live inside refresh.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!publicSupabaseConfig()) return;
    const supabase = createClient();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        clearOfflineLedgerStorage();
        return;
      }
      if (session?.user) prepareLedgerCacheForUser(session.user.id);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  function assertWritable() {
    if (mode === "live" && typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error("You are offline. This change was not saved.");
    }
    const blocked = staffWriteBlock(role);
    if (blocked) throw new Error(blocked);
  }

  function assertOwner() {
    if (!canEditSettings(role)) throw new Error("Only the owner can change school settings.");
  }

  async function afterDemo(message: string) {
    const demo = demoRef.current;
    if (!demo) return;
    setSnapshot(demo.load());
    notify(message);
  }

  async function afterLive(message: string) {
    const live = liveRef.current;
    if (!live) return;
    try {
      await applyLive(live);
      notify(message);
    } catch (error) {
      notify(`Saved, but the screen could not refresh: ${errorMessage(error)}`, "err");
    }
  }

  const value = useMemo<LedgerContextValue>(() => {
    const students = snapshot.school
      ? buildStudentViews(snapshot.students, snapshot.payments, termScope(snapshot.school))
      : buildStudentViews(snapshot.students, snapshot.payments, { term: "", academicYear: "" });
    return {
      ready,
      mode,
      platformAdmin,
      usingCache,
      offline,
      notice,
      dismissNotice: () => setNotice(null),
      report: notify,
      school: snapshot.school,
      role,
      members,
      canWrite: canWriteLedger(role),
      canManageStaff: canManageStaff(role),
      canEditSettings: canEditSettings(role),
      students,
      payments: snapshot.payments,
      feeding: snapshot.feeding,
      messages: snapshot.messages,
      refresh,
      async createSchool(input) {
        assertWritable();
        assertAcademicPeriod(input.term, input.academicYear);
        if (!input.name.trim()) throw new Error("School name is required.");
        try {
          if (mode === "demo") {
            demoRef.current?.createSchool(input);
            await afterDemo("School saved on this device.");
            return;
          }
          await liveRef.current?.createSchool(input);
          await afterLive("School saved.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async saveSchool(patch) {
        if (!snapshot.school) throw new Error("Create the school first.");
        const next = { ...snapshot.school, ...patch };
        assertWritable();
        assertOwner();
        assertAcademicPeriod(next.term, next.academicYear);
        try {
          if (mode === "demo") {
            demoRef.current?.saveSchool(next);
            await afterDemo("Settings saved on this device.");
            return;
          }
          await liveRef.current?.saveSchool(next);
          await afterLive("Settings saved.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async addStudent(input) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            demoRef.current?.addStudent(input);
            await afterDemo("Student added.");
            return;
          }
          await liveRef.current?.addStudent(snapshot.school, input);
          await afterLive("Student added.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async removeStudent(id) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            demoRef.current?.removeStudent(id);
            await afterDemo("Student removed.");
            return;
          }
          await liveRef.current?.removeStudent(snapshot.school, id);
          await afterLive("Student removed.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async archiveStudent(id) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            demoRef.current?.archiveStudent(id);
            await afterDemo("Student archived. Their payments stay in this term's totals.");
            return;
          }
          await liveRef.current?.archiveStudent(snapshot.school, id);
          await afterLive("Student archived. Their payments stay in this term's totals.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async restoreStudent(id) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            demoRef.current?.restoreStudent(id);
            await afterDemo("Student restored to the roll.");
            return;
          }
          await liveRef.current?.restoreStudent(snapshot.school, id);
          await afterLive("Student restored to the roll.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async recordPayment(input) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          const payment =
            mode === "demo"
              ? demoRef.current!.recordPayment(input)
              : await liveRef.current!.recordPayment(snapshot.school, snapshot.students, snapshot.payments, input);
          if (mode === "demo") await afterDemo("Payment recorded.");
          else await afterLive("Payment recorded.");
          return payment;
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async voidPayment(paymentId, reason) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            demoRef.current?.voidPayment(paymentId, reason);
            await afterDemo("Payment voided. It stays on the ledger and no longer counts toward the balance.");
            return;
          }
          await liveRef.current?.voidPayment(snapshot.school, paymentId, reason);
          await afterLive("Payment voided. It stays on the ledger and no longer counts toward the balance.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async markFeeding(studentId, date) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          const result =
            mode === "demo"
              ? demoRef.current!.markFeeding(studentId, date)
              : await liveRef.current!.markFeeding(snapshot.school, studentId, date);
          if (mode === "demo") setSnapshot(demoRef.current!.load());
          else await applyLive(liveRef.current!);
          notify(result === "already" ? "Already marked for that day." : "Feeding fee marked.");
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async markAllFeeding(date) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            const result = demoRef.current!.markAllFeeding(date);
            setSnapshot(demoRef.current!.load());
            notify(`Marked ${result.marked} students. ${result.already} were already marked.`);
            return;
          }
          let marked = 0;
          let already = 0;
          const errors: string[] = [];
          for (const student of snapshot.students) {
            if (!onActiveRoll(student)) continue;
            try {
              const result = await liveRef.current!.markFeeding(snapshot.school, student.id, date);
              if (result === "marked") marked += 1;
              else already += 1;
            } catch (error) {
              errors.push(errorMessage(error));
            }
          }
          await applyLive(liveRef.current!);
          if (errors.length) {
            notify(`Marked ${marked}. ${errors[0]}`, "err");
            return;
          }
          notify(`Marked ${marked} students. ${already} were already marked.`);
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async logMessage(input) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            demoRef.current?.logMessage(input);
            setSnapshot(demoRef.current!.load());
            return;
          }
          await liveRef.current?.logMessage(snapshot.school, input);
          await applyLive(liveRef.current!);
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      async listMomoImports() {
        if (!snapshot.school) return [];
        if (mode === "demo") return demoRef.current?.listStatementImports() ?? [];
        return liveRef.current?.listStatementImports(snapshot.school) ?? [];
      },
      async postMomoImport(input) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        const recorded = new Set(snapshot.payments.map((payment) => payment.txnId.trim()));
        let currentStudents = snapshot.students;
        let currentPayments = snapshot.payments;
        const method = paymentMethodFor(input.provider);
        let posted = 0;
        let skipped = 0;
        let alreadyRecorded = 0;
        const errors: string[] = [];
        const auditRows: Array<{
          txnId: string;
          amount: number;
          paidOn: string;
          narration: string;
          payerPhone: string;
          studentId: string | null;
          outcome: "posted" | "skipped" | "already_recorded" | "unmatched";
          confidence: string;
          reason: string;
        }> = [];

        for (const decision of input.decisions) {
          if (recorded.has(decision.txnId.trim())) {
            alreadyRecorded += 1;
            auditRows.push({ ...decision, outcome: "already_recorded", studentId: decision.studentId });
            continue;
          }
          if (decision.action !== "post" || !decision.studentId) {
            skipped += 1;
            auditRows.push({
              ...decision,
              outcome: decision.studentId ? "skipped" : "unmatched",
            });
            continue;
          }
          try {
            if (mode === "demo") {
              demoRef.current!.recordPayment({
                studentId: decision.studentId,
                amount: decision.amount,
                method,
                paidOn: decision.paidOn,
                txnId: decision.txnId,
                notes: `MoMo import: ${decision.narration}`.slice(0, 240),
              });
            } else {
              await liveRef.current!.recordPayment(snapshot.school, currentStudents, currentPayments, {
                studentId: decision.studentId,
                amount: decision.amount,
                method,
                paidOn: decision.paidOn,
                txnId: decision.txnId,
                notes: `MoMo import: ${decision.narration}`.slice(0, 240),
              });
            }
            recorded.add(decision.txnId.trim());
            posted += 1;
            auditRows.push({ ...decision, outcome: "posted" });
            if (mode === "live") {
              const loaded = await liveRef.current!.load();
              currentPayments = loaded.snapshot.payments;
              currentStudents = loaded.snapshot.students;
            } else {
              const loaded = demoRef.current!.load();
              currentPayments = loaded.payments;
              currentStudents = loaded.students;
            }
          } catch (error) {
            const message = errorMessage(error);
            if (/already been used|duplicate|unique/i.test(message)) {
              alreadyRecorded += 1;
              recorded.add(decision.txnId.trim());
              auditRows.push({ ...decision, outcome: "already_recorded" });
            } else {
              skipped += 1;
              errors.push(`${decision.txnId}: ${message}`);
              auditRows.push({ ...decision, outcome: "skipped", reason: message });
            }
          }
        }

        const matchedCount = input.decisions.filter((row) => row.studentId).length;
        try {
          if (mode === "demo") {
            demoRef.current?.saveStatementImport({
              fileName: input.fileName,
              provider: input.provider,
              rowCount: input.decisions.length,
              matchedCount,
              postedCount: posted,
              skippedCount: skipped,
              alreadyRecordedCount: alreadyRecorded,
            });
            await afterDemo(`Posted ${posted} MoMo payment${posted === 1 ? "" : "s"}.`);
          } else {
            await liveRef.current?.saveStatementImport(snapshot.school, {
              fileName: input.fileName,
              provider: input.provider,
              rowCount: input.decisions.length,
              matchedCount,
              postedCount: posted,
              skippedCount: skipped,
              alreadyRecordedCount: alreadyRecorded,
              rows: auditRows,
            });
            await afterLive(`Posted ${posted} MoMo payment${posted === 1 ? "" : "s"}.`);
          }
        } catch (error) {
          notify(`Payments were processed, but the import audit was not saved: ${errorMessage(error)}`, "err");
        }
        return { posted, skipped, alreadyRecorded, errors };
      },
      async importStudents(input) {
        if (!snapshot.school) throw new Error("Create the school first.");
        assertWritable();
        try {
          if (mode === "demo") {
            const result = demoRef.current!.importStudents(input.rows);
            await afterDemo(`Imported ${result.createdCount} student${result.createdCount === 1 ? "" : "s"}.`);
            return result;
          }
          const response = await fetch("/api/students/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          });
          const body = (await response.json()) as { error?: string; createdCount?: number; skippedCount?: number; duplicateCount?: number };
          if (!response.ok) throw new Error(body.error || "The students could not be imported.");
          await afterLive(`Imported ${body.createdCount ?? 0} student${body.createdCount === 1 ? "" : "s"}.`);
          return {
            createdCount: body.createdCount ?? 0,
            skippedCount: body.skippedCount ?? 0,
            duplicateCount: body.duplicateCount ?? 0,
          };
        } catch (error) {
          notify(errorMessage(error), "err");
          throw error;
        }
      },
      setDemoRole(nextRole) {
        if (mode !== "demo") return;
        demoRef.current?.setRole(nextRole);
        setRole(nextRole);
        setMembers(demoRef.current?.members() ?? []);
      },
      resetDemo() {
        if (mode !== "demo") return;
        demoRef.current?.reset();
        setSnapshot(demoRef.current?.load() ?? emptySnapshot);
        notify("Demo data reset on this device.");
      },
      async signOut() {
        clearOfflineLedgerStorage();
        writeAppMode(null);
        if (mode === "live" && publicSupabaseConfig()) {
          const { error } = await createClient().auth.signOut();
          if (error) {
            notify(error.message, "err");
            await refresh();
            return;
          }
        }
        setSnapshot(emptySnapshot);
        router.push("/login");
        router.refresh();
      },
    };
    // The callbacks close over the latest snapshot on each render via useMemo deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyLive, members, mode, notice, offline, platformAdmin, ready, refresh, role, router, snapshot, usingCache, notify]);

  return (
    <LedgerContext.Provider value={value}>
      {ready && loadError && !snapshot.school ? <LoadFailure message={loadError} onRetry={() => void refresh()} /> : children}
    </LedgerContext.Provider>
  );
}

function LoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center p-6">
      <RouteStatus
        tone="error"
        title="The school could not be loaded"
        body={message}
        action={
          <button type="button" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-4 font-semibold text-clay-700" onClick={onRetry}>
            Try again
          </button>
        }
      />
    </main>
  );
}

async function liveAuth(): Promise<{ state: "signed-in"; userId: string } | { state: "signed-out" } | { state: "unknown" }> {
  if (!publicSupabaseConfig()) return { state: "signed-out" };
  try {
    const { data, error } = await createClient().auth.getUser();
    if (error && isNetworkError(error)) return { state: "unknown" };
    if (!data.user) return { state: "signed-out" };
    return { state: "signed-in", userId: data.user.id };
  } catch (error) {
    if (isNetworkError(error)) return { state: "unknown" };
    return { state: "signed-out" };
  }
}

function isSignInRequired(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes("sign in required") || message.includes("auth session missing") || message.includes("invalid jwt");
}

export function useLedger(): LedgerContextValue {
  const value = useContext(LedgerContext);
  if (!value) throw new Error("useLedger must be used inside the school app.");
  return value;
}
