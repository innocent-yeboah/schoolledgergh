import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminLayout from "@/app/admin/layout";
import { GET as getActivity } from "@/app/api/admin/activity/route";
import { GET as getConsoleSchools } from "@/app/api/admin/console/schools/route";
import { GET as getHealth } from "@/app/api/admin/health/route";
import { GET as getOverview } from "@/app/api/admin/overview/route";
import { GET as getSchoolDetail } from "@/app/api/admin/schools/[id]/route";
import { healthContainsSecret, integrationHealth } from "@/lib/admin/health";
import { buildOverview, summarizeConsoleSchools } from "@/lib/admin/metrics";
import { eventRow, type PlatformEventInput } from "@/lib/events/types";
import { logPlatformEvent } from "@/lib/events/log";
import { proxy } from "@/proxy";

const { authState, inserts } = vi.hoisted(() => ({
  authState: {
    claims: null as { email?: string; sub?: string } | null,
    user: null as { id: string; email: string } | null,
    isPlatformAdmin: false,
    serviceEnabled: false,
    demo: "",
  },
  inserts: [] as Record<string, unknown>[],
}));

vi.mock("server-only", () => ({}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  },
  usePathname: () => "/admin",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "slgh_mode" && authState.demo ? { name, value: authState.demo } : undefined),
  }),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({ data: { claims: authState.claims } }),
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: authState.user }, error: null }),
    },
  }),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => {
    if (!authState.serviceEnabled) return null;
    return {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: table === "profiles" ? { is_platform_admin: authState.isPlatformAdmin } : null,
              error: null,
            }),
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
          order: () => ({
            limit: async () => ({ data: [], error: null }),
          }),
        }),
        insert: async (row: Record<string, unknown>) => {
          inserts.push({ table, ...row });
          return { error: null };
        },
      }),
    };
  },
}));

vi.mock("@/lib/supabase/admin", () => ({
  createServiceClient: () => {
    if (!authState.serviceEnabled) return null;
    const empty = { data: [], error: null };
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: async () => empty,
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (value: typeof empty) => unknown) => Promise.resolve(empty).then(resolve),
    };
    return {
      from: () => chain,
    };
  },
}));

const ENV_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "ADMIN_EMAILS",
  "SUPABASE_SECRET_KEY",
  "PAYSTACK_SECRET_KEY",
  "SMS_API_KEY",
  "SMS_LIVE",
] as const;

const savedEnv = new Map<string, string | undefined>();

function signIn(email: string, id = "user-1") {
  authState.claims = { email, sub: id };
  authState.user = { id, email };
}

function locationPath(response: Response): string {
  const location = response.headers.get("location");
  expect(location).toBeTruthy();
  return new URL(location!, "http://localhost").pathname;
}

beforeEach(() => {
  authState.claims = null;
  authState.user = null;
  authState.isPlatformAdmin = false;
  authState.serviceEnabled = false;
  authState.demo = "";
  inserts.length = 0;
  for (const key of ENV_KEYS) {
    if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public-key";
});

describe("owner console gating", () => {
  const pages = ["/admin", "/admin/schools", "/admin/schools/school-1", "/admin/activity", "/admin/health"];
  const apis = [
    () => getOverview(),
    () => getConsoleSchools(),
    () => getActivity(new Request("http://localhost/api/admin/activity")),
    () => getHealth(),
    () => getSchoolDetail(new Request("http://localhost/api/admin/schools/school-1"), { params: Promise.resolve({ id: "school-1" }) }),
  ];

  it("redirects a signed-in school user away from every console page", async () => {
    signIn("school@example.com");
    authState.serviceEnabled = true;
    for (const path of pages) {
      const response = await proxy(new NextRequest(`http://localhost${path}`));
      expect(response.status).toBe(307);
      expect(locationPath(response)).toBe("/app");
    }
    await expect(AdminLayout({ children: null })).rejects.toThrow("NEXT_REDIRECT:/app");
  });

  it("returns 403 when a signed-in school user calls every console API", async () => {
    signIn("school@example.com");
    authState.serviceEnabled = true;
    for (const call of apis) {
      const response = await call();
      expect(response.status).toBe(403);
    }
    for (const path of ["/api/admin/overview", "/api/admin/console/schools", "/api/admin/activity", "/api/admin/health", "/api/admin/schools/school-1"]) {
      const proxied = await proxy(new NextRequest(`http://localhost${path}`));
      expect(proxied.status).toBe(403);
    }
  });

  it("lets an allowlisted admin open console pages", async () => {
    process.env.ADMIN_EMAILS = "owner@school.edu.gh";
    signIn("owner@school.edu.gh", "admin-1");
    for (const path of pages) {
      const response = await proxy(new NextRequest(`http://localhost${path}`));
      expect(response.status).toBe(200);
    }
    await expect(AdminLayout({ children: "console" })).resolves.toBeTruthy();
  });
});

describe("event logging", () => {
  it("builds an append-only event row and rejects an empty summary", () => {
    const row = eventRow({
      eventType: "payment_voided",
      summary: "Payment voided: Recorded twice",
      schoolId: "school-1",
      metadata: { reason: "Recorded twice" },
    });
    expect(row.event_type).toBe("payment_voided");
    expect(row.summary).toContain("Recorded twice");
    expect(() => eventRow({ eventType: "sign_in", summary: "   " })).toThrow(/summary/);
  });

  it("writes through the service client and treats duplicates as success", async () => {
    const client = {
      from: () => ({
        insert: async () => ({ error: null }),
      }),
    };
    await expect(logPlatformEvent({ eventType: "sign_in", summary: "A user signed in." }, client)).resolves.toEqual({ ok: true });
    const duplicate = {
      from: () => ({
        insert: async () => ({ error: { message: "duplicate key", code: "23505" } }),
      }),
    };
    await expect(logPlatformEvent({ eventType: "sign_up", summary: "A new account signed up." }, duplicate)).resolves.toEqual({ ok: true });
  });
});

describe("metrics and health", () => {
  it("counts term collections, voids, and follow-up alerts", () => {
    const now = new Date("2026-12-29T12:00:00Z");
    const schools = summarizeConsoleSchools({
      schools: [
        {
          id: "s1",
          user_id: "u1",
          name: "Ama School",
          admin_name: "Ama",
          phone: "",
          email: "ama@school.test",
          address: "",
          term: "Term 1",
          academic_year: "2026/2027",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
          plan: "pilot",
          account_status: "pilot",
        },
        {
          id: "s2",
          user_id: "u2",
          name: "Kojo School",
          admin_name: "Kojo",
          phone: "",
          email: "kojo@school.test",
          address: "",
          term: "Term 1",
          academic_year: "2026/2027",
          created_at: "2026-11-01T00:00:00Z",
          updated_at: "2026-11-01T00:00:00Z",
          plan: "term",
          account_status: "active",
        },
      ],
      students: [
        { school_id: "s1", archived_at: null, term_fee: 400 },
        { school_id: "s1", archived_at: "2026-12-02T00:00:00Z", term_fee: 400 },
        { school_id: "s2", archived_at: null, term_fee: 500 },
      ],
      payments: [
        { school_id: "s1", amount: 150, term: "Term 1", academic_year: "2026/2027", status: "recorded", paid_on: "2026-12-29", created_at: "2026-12-29T08:00:00Z" },
        { school_id: "s1", amount: 50, term: "Term 1", academic_year: "2026/2027", status: "void", paid_on: "2026-12-20", created_at: "2026-12-20T08:00:00Z", voided_at: "2026-12-21T08:00:00Z" },
        { school_id: "s2", amount: 200, term: "Term 1", academic_year: "2026/2027", status: "recorded", paid_on: "2026-12-10", created_at: "2026-12-10T08:00:00Z" },
      ],
      imports: [{ school_id: "s1", created_at: "2026-12-28T08:00:00Z" }],
      messages: [{ school_id: "s1", message_type: "reminder", created_at: "2026-12-28T09:00:00Z" }],
    });
    expect(schools[0]).toMatchObject({ name: "Ama School", studentCount: 1, feesDue: 400, feesCollected: 150, collectionRate: 37.5, momoImports: 1, remindersSent: 1, voidsThisTerm: 1 });
    const overview = buildOverview({
      schools,
      payments: [
        { school_id: "s1", amount: 150, term: "Term 1", academic_year: "2026/2027", status: "recorded", paid_on: "2026-12-29", created_at: "2026-12-29T08:00:00Z" },
        { school_id: "s2", amount: 200, term: "Term 1", academic_year: "2026/2027", status: "recorded", paid_on: "2026-12-10", created_at: "2026-12-10T08:00:00Z" },
      ],
      profiles: [{ id: "u1", created_at: "2026-12-28T00:00:00Z" }],
      activityDays: ["2026-12-29"],
      now,
    });
    expect(overview.schools).toEqual({ total: 2, active: 1, pilot: 1, inactive: 0 });
    expect(overview.students).toBe(2);
    expect(overview.collectionsThisTerm).toBe(350);
    expect(overview.paymentsToday).toBe(1);
    expect(overview.newSignups).toBe(1);
    expect(overview.trend).toHaveLength(30);
    expect(overview.alerts.some((alert) => alert.schoolId === "s2" && alert.kind === "inactive")).toBe(true);
  });

  it("reports integration flags as yes/no and never echoes secret values", () => {
    const env = {
      PAYSTACK_SECRET_KEY: "sk_test_example_secret_value",
      SMS_API_KEY: "sms-secret-value",
      SMS_LIVE: "true",
      SUPABASE_SECRET_KEY: "sb_secret_example_value",
    };
    const health = integrationHealth(env);
    expect(health.flags.every((flag) => typeof flag.ok === "boolean")).toBe(true);
    expect(health.flags.find((flag) => flag.id === "paystack")?.ok).toBe(true);
    expect(health.flags.find((flag) => flag.id === "sms_live")?.ok).toBe(true);
    expect(healthContainsSecret(health, env)).toBe(false);
    expect(JSON.stringify(health)).not.toContain("sk_test_");
    expect(JSON.stringify(health)).not.toContain("sb_secret_");
  });
});

describe("event input typing", () => {
  it("keeps owner school views in the event list", () => {
    const input: PlatformEventInput = {
      eventType: "owner_viewed_school",
      actorEmail: "owner@school.edu.gh",
      schoolId: "s1",
      schoolName: "Ama School",
      summary: "owner@school.edu.gh opened Ama School.",
    };
    expect(eventRow(input).event_type).toBe("owner_viewed_school");
  });
});
