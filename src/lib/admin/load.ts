import "server-only";
import {
  accraDay,
  buildOverview,
  summarizeConsoleSchools,
  type ConsoleImportRow,
  type ConsoleMessageRow,
  type ConsolePaymentRow,
  type ConsoleProfileRow,
  type ConsoleSchoolRow,
  type ConsoleStudentRow,
  type OverviewMetrics,
  type SchoolConsoleRow,
} from "@/lib/admin/metrics";
import { isPlatformEventType, type PlatformEventRecord } from "@/lib/events/types";
import type { createServiceClient } from "@/lib/supabase/admin";

type Service = NonNullable<ReturnType<typeof createServiceClient>>;

export type ConsoleDataset = {
  schools: SchoolConsoleRow[];
  payments: ConsolePaymentRow[];
  profiles: ConsoleProfileRow[];
  events: PlatformEventRecord[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function mapEvent(row: {
  id: string;
  occurred_at: string;
  event_type: string;
  actor_user_id: string | null;
  actor_email: string | null;
  school_id: string | null;
  school_name: string | null;
  summary: string;
  metadata: unknown;
  source: string;
}): PlatformEventRecord | null {
  if (!isPlatformEventType(row.event_type)) return null;
  return {
    id: row.id,
    occurredAt: row.occurred_at,
    eventType: row.event_type,
    actorUserId: row.actor_user_id,
    actorEmail: row.actor_email ?? "",
    schoolId: row.school_id,
    schoolName: row.school_name ?? "",
    summary: row.summary,
    metadata: asRecord(row.metadata),
    source: row.source,
  };
}

export async function loadConsoleDataset(service: Service): Promise<ConsoleDataset> {
  const [schools, students, payments, imports, messages, members, profiles, events, payouts] = await Promise.all([
    service.from("schools").select("id, user_id, name, admin_name, phone, email, address, term, academic_year, created_at, updated_at, plan, account_status").order("name"),
    service.from("students").select("school_id, archived_at, term_fee, updated_at, created_at"),
    service.from("payments").select("school_id, amount, term, academic_year, status, paid_on, created_at, voided_at"),
    service.from("statement_imports").select("school_id, created_at"),
    service.from("message_log").select("school_id, message_type, created_at"),
    service.from("school_members").select("school_id, user_id, role, full_name, email"),
    service.from("profiles").select("id, created_at"),
    service.from("platform_events").select("id, occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source").order("occurred_at", { ascending: false }).limit(500),
    service.from("school_payouts").select("school_id, status"),
  ]);
  const failure = schools.error || students.error || payments.error || imports.error || messages.error || members.error || profiles.error || events.error || payouts.error;
  if (failure) throw new Error(failure.message);

  const summarized = summarizeConsoleSchools({
    schools: (schools.data ?? []) as ConsoleSchoolRow[],
    students: (students.data ?? []) as ConsoleStudentRow[],
    payments: (payments.data ?? []) as ConsolePaymentRow[],
    imports: (imports.data ?? []) as ConsoleImportRow[],
    messages: (messages.data ?? []) as ConsoleMessageRow[],
    members: (members.data ?? []) as Array<{ school_id: string }>,
    payouts: (payouts.data ?? []) as Array<{ school_id: string; status: string | null }>,
  });

  return {
    schools: summarized,
    payments: (payments.data ?? []) as ConsolePaymentRow[],
    profiles: (profiles.data ?? []) as ConsoleProfileRow[],
    events: ((events.data ?? []) as Parameters<typeof mapEvent>[0][]).map(mapEvent).filter((row): row is PlatformEventRecord => Boolean(row)),
  };
}

export function overviewFromDataset(dataset: ConsoleDataset, now = new Date()): OverviewMetrics {
  return buildOverview({
    schools: dataset.schools,
    payments: dataset.payments,
    profiles: dataset.profiles,
    activityDays: dataset.events.map((event) => accraDay(event.occurredAt)).filter(Boolean),
    now,
  });
}

export async function loadSchoolDetail(service: Service, schoolId: string) {
  const dataset = await loadConsoleDataset(service);
  const school = dataset.schools.find((row) => row.id === schoolId);
  if (!school) return null;
  const members = await service.from("school_members").select("user_id, role, full_name, email, created_at").eq("school_id", schoolId).order("created_at");
  if (members.error) throw new Error(members.error.message);
  const recent = dataset.events.filter((event) => event.schoolId === schoolId).slice(0, 20);
  const users = (members.data ?? []).map((row) => ({
    id: row.user_id as string,
    name: (row.full_name as string) || school.adminName || "Staff",
    phone: school.phone,
    email: (row.email as string) || school.email,
    role: row.role === "owner" ? "Owner / Head" : row.role === "bursar" ? "Bursar" : "Viewer / Accountant",
    createdAt: (row.created_at as string) ?? school.createdAt,
  }));
  return {
    school,
    users: users.length ? users : [
      {
        id: school.userId,
        name: school.adminName || "School admin",
        phone: school.phone,
        email: school.email,
        role: "Owner / Head",
        createdAt: school.createdAt,
      },
    ],
    recent,
  };
}

export async function loadRecentErrors(service: Service) {
  const result = await service
    .from("app_errors")
    .select("id, occurred_at, source, path, message, digest")
    .order("occurred_at", { ascending: false })
    .limit(20);
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []).map((row) => ({
    id: row.id as string,
    occurredAt: row.occurred_at as string,
    source: row.source as string,
    path: row.path as string,
    message: row.message as string,
    digest: row.digest as string,
  }));
}
