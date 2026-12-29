import { accraPaidOn } from "@/lib/paystack/money";
import { asPayoutStatus, type PayoutStatus } from "@/lib/paystack/payout";
import { roundMoney } from "@/lib/format";

export type SchoolStatus = "active" | "pilot" | "inactive";
export type SchoolPlan = "pilot" | "term" | "annual";

export type ConsoleSchoolRow = {
  id: string;
  user_id: string;
  name: string;
  admin_name: string;
  phone: string;
  email: string;
  address: string;
  term: string;
  academic_year: string;
  created_at: string;
  updated_at?: string | null;
  plan?: string | null;
  account_status?: string | null;
};

export type ConsoleStudentRow = {
  school_id: string;
  archived_at?: string | null;
  term_fee: number | string;
  updated_at?: string | null;
  created_at?: string | null;
};

export type ConsolePaymentRow = {
  school_id: string;
  amount: number | string;
  term: string;
  academic_year: string;
  status: string;
  paid_on: string;
  created_at: string;
  voided_at?: string | null;
};

export type ConsoleImportRow = { school_id: string; created_at: string };
export type ConsoleMessageRow = {
  school_id: string;
  message_type: string;
  created_at: string;
};
export type ConsoleProfileRow = { id: string; created_at: string };
export type ConsolePayoutRow = { school_id: string; status: string | null };

export type SchoolConsoleRow = {
  id: string;
  userId: string;
  name: string;
  adminName: string;
  phone: string;
  email: string;
  address: string;
  term: string;
  academicYear: string;
  plan: SchoolPlan;
  status: SchoolStatus;
  studentCount: number;
  feesDue: number;
  feesCollected: number;
  collectionRate: number;
  lastActivityAt: string | null;
  staffCount: number;
  momoImports: number;
  remindersSent: number;
  voidsThisTerm: number;
  payoutStatus: PayoutStatus;
  createdAt: string;
};

export type DailyPoint = {
  date: string;
  collections: number;
  activity: number;
};

export type ConsoleAlert = {
  schoolId: string;
  schoolName: string;
  kind: "inactive" | "voids";
  detail: string;
};

export type OverviewMetrics = {
  schools: { total: number; active: number; pilot: number; inactive: number };
  students: number;
  collectionsThisTerm: number;
  paymentsToday: number;
  paymentsThisWeek: number;
  newSignups: number;
  trend: DailyPoint[];
  alerts: ConsoleAlert[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function asPlan(value: string | null | undefined): SchoolPlan {
  return value === "term" || value === "annual" ? value : "pilot";
}

export function asStatus(value: string | null | undefined): SchoolStatus {
  return value === "active" || value === "inactive" ? value : "pilot";
}

export function accraDay(iso: string | Date): string {
  const date = iso instanceof Date ? iso : new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return "";
  return accraPaidOn(date);
}

export function startOfAccraWeek(now = new Date()): string {
  const today = accraPaidOn(now);
  const noon = new Date(`${today}T12:00:00Z`);
  const weekday = noon.getUTCDay();
  const mondayOffset = weekday === 0 ? 6 : weekday - 1;
  noon.setUTCDate(noon.getUTCDate() - mondayOffset);
  return accraPaidOn(noon);
}

export function daysAgoAccra(days: number, now = new Date()): string {
  const today = accraPaidOn(now);
  const noon = new Date(`${today}T12:00:00Z`);
  noon.setUTCDate(noon.getUTCDate() - days);
  return accraPaidOn(noon);
}

function later(current: string | null, candidate: string | null | undefined): string | null {
  if (!candidate) return current;
  if (!current) return candidate;
  return candidate > current ? candidate : current;
}

function isReminder(messageType: string): boolean {
  return messageType === "reminder" || messageType === "sms";
}

export function summarizeConsoleSchools(input: {
  schools: ConsoleSchoolRow[];
  students: ConsoleStudentRow[];
  payments: ConsolePaymentRow[];
  imports: ConsoleImportRow[];
  messages: ConsoleMessageRow[];
  members?: Array<{ school_id: string }>;
  payouts?: ConsolePayoutRow[];
}): SchoolConsoleRow[] {
  const students = new Map<string, { count: number; due: number; last: string | null }>();
  for (const student of input.students) {
    const current = students.get(student.school_id) ?? { count: 0, due: 0, last: null };
    current.last = later(current.last, student.updated_at ?? student.created_at);
    if (!student.archived_at) {
      current.count += 1;
      current.due = roundMoney(current.due + Number(student.term_fee));
    }
    students.set(student.school_id, current);
  }

  const collected = new Map<string, number>();
  const voids = new Map<string, number>();
  const paymentActivity = new Map<string, string | null>();
  const schoolById = new Map(input.schools.map((school) => [school.id, school]));
  for (const payment of input.payments) {
    const school = schoolById.get(payment.school_id);
    paymentActivity.set(payment.school_id, later(paymentActivity.get(payment.school_id) ?? null, payment.voided_at ?? payment.created_at));
    if (!school) continue;
    if (payment.term !== school.term || payment.academic_year !== school.academic_year) continue;
    if (payment.status === "void") {
      voids.set(payment.school_id, (voids.get(payment.school_id) ?? 0) + 1);
      continue;
    }
    if (payment.status !== "recorded") continue;
    collected.set(payment.school_id, roundMoney((collected.get(payment.school_id) ?? 0) + Number(payment.amount)));
  }

  const imports = new Map<string, { count: number; last: string | null }>();
  for (const row of input.imports) {
    const current = imports.get(row.school_id) ?? { count: 0, last: null };
    current.count += 1;
    current.last = later(current.last, row.created_at);
    imports.set(row.school_id, current);
  }

  const staff = new Map<string, number>();
  for (const row of input.members ?? []) {
    staff.set(row.school_id, (staff.get(row.school_id) ?? 0) + 1);
  }

  const payouts = new Map<string, PayoutStatus>();
  for (const row of input.payouts ?? []) {
    payouts.set(row.school_id, asPayoutStatus(row.status));
  }

  const reminders = new Map<string, { count: number; last: string | null }>();
  for (const row of input.messages) {
    if (!isReminder(row.message_type)) continue;
    const current = reminders.get(row.school_id) ?? { count: 0, last: null };
    current.count += 1;
    current.last = later(current.last, row.created_at);
    reminders.set(row.school_id, current);
  }

  return input.schools
    .map((school) => {
      const roll = students.get(school.id) ?? { count: 0, due: 0, last: null };
      const feesCollected = collected.get(school.id) ?? 0;
      const feesDue = roll.due;
      const lastActivityAt = [
        school.updated_at,
        school.created_at,
        roll.last,
        paymentActivity.get(school.id),
        imports.get(school.id)?.last,
        reminders.get(school.id)?.last,
      ].reduce<string | null>((latest, value) => later(latest, value), null);
      return {
        id: school.id,
        userId: school.user_id,
        name: school.name,
        adminName: school.admin_name,
        phone: school.phone,
        email: school.email,
        address: school.address,
        term: school.term,
        academicYear: school.academic_year,
        plan: asPlan(school.plan),
        status: asStatus(school.account_status),
        studentCount: roll.count,
        feesDue,
        feesCollected,
        collectionRate: feesDue > 0 ? roundMoney((feesCollected / feesDue) * 100) : 0,
        lastActivityAt,
        staffCount: staff.get(school.id) ?? 1,
        momoImports: imports.get(school.id)?.count ?? 0,
        remindersSent: reminders.get(school.id)?.count ?? 0,
        voidsThisTerm: voids.get(school.id) ?? 0,
        payoutStatus: payouts.get(school.id) ?? "not_set",
        createdAt: school.created_at,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function buildTrend(
  payments: ConsolePaymentRow[],
  activityDays: string[],
  now = new Date(),
): DailyPoint[] {
  const start = daysAgoAccra(29, now);
  const points = new Map<string, DailyPoint>();
  for (let i = 0; i < 30; i += 1) {
    const date = daysAgoAccra(29 - i, now);
    points.set(date, { date, collections: 0, activity: 0 });
  }
  for (const payment of payments) {
    if (payment.status !== "recorded") continue;
    const day = payment.paid_on || accraDay(payment.created_at);
    const point = points.get(day);
    if (!point || day < start) continue;
    point.collections = roundMoney(point.collections + Number(payment.amount));
  }
  for (const day of activityDays) {
    const point = points.get(day);
    if (point) point.activity += 1;
  }
  return [...points.values()];
}

export function schoolAlerts(schools: SchoolConsoleRow[], now = new Date()): ConsoleAlert[] {
  const cutoff = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  const alerts: ConsoleAlert[] = [];
  for (const school of schools) {
    if (!school.lastActivityAt || school.lastActivityAt < cutoff) {
      alerts.push({
        schoolId: school.id,
        schoolName: school.name,
        kind: "inactive",
        detail: "No activity in 7 or more days.",
      });
    }
    if (school.voidsThisTerm >= 5 || (school.voidsThisTerm >= 3 && school.studentCount > 0 && school.voidsThisTerm / Math.max(school.studentCount, 1) >= 0.2)) {
      alerts.push({
        schoolId: school.id,
        schoolName: school.name,
        kind: "voids",
        detail: `${school.voidsThisTerm} voided payments this term.`,
      });
    }
  }
  return alerts;
}

export function buildOverview(input: {
  schools: SchoolConsoleRow[];
  payments: ConsolePaymentRow[];
  profiles: ConsoleProfileRow[];
  activityDays: string[];
  now?: Date;
}): OverviewMetrics {
  const now = input.now ?? new Date();
  const today = accraPaidOn(now);
  const weekStart = startOfAccraWeek(now);
  const signupCutoff = daysAgoAccra(7, now);
  let paymentsToday = 0;
  let paymentsThisWeek = 0;
  for (const payment of input.payments) {
    if (payment.status !== "recorded") continue;
    const day = accraDay(payment.created_at);
    if (day === today) paymentsToday += 1;
    if (day >= weekStart && day <= today) paymentsThisWeek += 1;
  }
  const counts = { total: input.schools.length, active: 0, pilot: 0, inactive: 0 };
  let students = 0;
  let collectionsThisTerm = 0;
  for (const school of input.schools) {
    counts[school.status] += 1;
    students += school.studentCount;
    collectionsThisTerm = roundMoney(collectionsThisTerm + school.feesCollected);
  }
  const newSignups = input.profiles.filter((profile) => accraDay(profile.created_at) >= signupCutoff).length;
  return {
    schools: counts,
    students,
    collectionsThisTerm,
    paymentsToday,
    paymentsThisWeek,
    newSignups,
    trend: buildTrend(input.payments, input.activityDays, now),
    alerts: schoolAlerts(input.schools, now),
  };
}

export function sortSchools(
  rows: SchoolConsoleRow[],
  key: keyof SchoolConsoleRow,
  direction: "asc" | "desc",
): SchoolConsoleRow[] {
  const sorted = [...rows].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (typeof left === "number" && typeof right === "number") return left - right;
    return String(left ?? "").localeCompare(String(right ?? ""));
  });
  return direction === "desc" ? sorted.reverse() : sorted;
}
