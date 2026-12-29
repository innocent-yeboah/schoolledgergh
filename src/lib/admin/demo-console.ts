import { suggestedAcademicPeriod } from "@/lib/academic";
import { buildOverview, type OverviewMetrics, type SchoolConsoleRow } from "@/lib/admin/metrics";
import type { PlatformEventRecord } from "@/lib/events/types";

export function demoConsoleSchools(now = new Date()): SchoolConsoleRow[] {
  const period = suggestedAcademicPeriod(now);
  const recent = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  const stale = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();
  return [
    {
      id: "demo-bright",
      userId: "demo-bright-user",
      name: "Bright Future Academy",
      adminName: "Adwoa Mensah",
      phone: "0244123456",
      email: "admin@brightfuture.edu.gh",
      address: "East Legon, Accra",
      term: period.term,
      academicYear: period.academicYear,
      plan: "pilot",
      status: "pilot",
      studentCount: 6,
      feesDue: 2400,
      feesCollected: 950,
      collectionRate: 39.58,
      lastActivityAt: recent,
      staffCount: 1,
      momoImports: 2,
      remindersSent: 4,
      voidsThisTerm: 1,
      payoutStatus: "verified",
      createdAt: stale,
    },
    {
      id: "demo-harbour",
      userId: "demo-harbour-user",
      name: "Harbour View School",
      adminName: "Kwesi Annan",
      phone: "0209988776",
      email: "admin@harbourview.edu.gh",
      address: "Takoradi",
      term: period.term,
      academicYear: period.academicYear,
      plan: "term",
      status: "active",
      studentCount: 80,
      feesDue: 64000,
      feesCollected: 21000,
      collectionRate: 32.81,
      lastActivityAt: stale,
      staffCount: 1,
      momoImports: 0,
      remindersSent: 12,
      voidsThisTerm: 6,
      payoutStatus: "not_set",
      createdAt: stale,
    },
    {
      id: "demo-quiet",
      userId: "demo-quiet-user",
      name: "Quiet Ridge Prep",
      adminName: "Efua Boateng",
      phone: "0277000111",
      email: "admin@quietridge.edu.gh",
      address: "Kumasi",
      term: period.term,
      academicYear: period.academicYear,
      plan: "pilot",
      status: "inactive",
      studentCount: 18,
      feesDue: 9000,
      feesCollected: 1200,
      collectionRate: 13.33,
      lastActivityAt: stale,
      staffCount: 1,
      momoImports: 1,
      remindersSent: 0,
      voidsThisTerm: 0,
      payoutStatus: "error",
      createdAt: stale,
    },
  ];
}

export function demoConsoleEvents(now = new Date()): PlatformEventRecord[] {
  return [
    {
      id: "evt-1",
      occurredAt: new Date(now.getTime() - 30 * 60 * 1000).toISOString(),
      eventType: "payment_recorded",
      actorUserId: "demo-bright-user",
      actorEmail: "admin@brightfuture.edu.gh",
      schoolId: "demo-bright",
      schoolName: "Bright Future Academy",
      summary: "Payment of GHS 150.00 recorded at Bright Future Academy.",
      metadata: { amount: 150 },
      source: "app",
    },
    {
      id: "evt-2",
      occurredAt: new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString(),
      eventType: "payment_voided",
      actorUserId: "demo-harbour-user",
      actorEmail: "",
      schoolId: "demo-harbour",
      schoolName: "Harbour View School",
      summary: "Payment of GHS 200.00 voided at Harbour View School: Recorded twice",
      metadata: { reason: "Recorded twice" },
      source: "app",
    },
    {
      id: "evt-3",
      occurredAt: new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString(),
      eventType: "school_created",
      actorUserId: "demo-quiet-user",
      actorEmail: "admin@quietridge.edu.gh",
      schoolId: "demo-quiet",
      schoolName: "Quiet Ridge Prep",
      summary: "Quiet Ridge Prep was registered.",
      metadata: {},
      source: "app",
    },
  ];
}

export function demoOverview(now = new Date()): OverviewMetrics {
  const schools = demoConsoleSchools(now);
  return buildOverview({
    schools,
    payments: [
      {
        school_id: "demo-bright",
        amount: 150,
        term: schools[0].term,
        academic_year: schools[0].academicYear,
        status: "recorded",
        paid_on: now.toISOString().slice(0, 10),
        created_at: now.toISOString(),
      },
      {
        school_id: "demo-harbour",
        amount: 800,
        term: schools[1].term,
        academic_year: schools[1].academicYear,
        status: "recorded",
        paid_on: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        created_at: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        school_id: "demo-quiet",
        amount: 300,
        term: schools[2].term,
        academic_year: schools[2].academicYear,
        status: "recorded",
        paid_on: new Date(now.getTime() - 12 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        created_at: new Date(now.getTime() - 12 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ],
    profiles: [{ id: "demo-quiet-user", created_at: now.toISOString() }],
    activityDays: [
      now.toISOString().slice(0, 10),
      new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    ],
    now,
  });
}
