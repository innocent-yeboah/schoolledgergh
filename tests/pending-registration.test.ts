import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as completeRegistration } from "@/app/api/session/complete-registration/route";
import { GET as sessionMe } from "@/app/api/session/me/route";
import { parsePendingSchool, pendingSchoolMetadata } from "@/lib/auth/pending-school";

const { authState } = vi.hoisted(() => ({
  authState: {
    user: null as {
      id: string;
      email: string;
      user_metadata?: Record<string, unknown>;
    } | null,
    schools: [] as Array<{ id: string; user_id: string; name: string }>,
    pending: [] as Array<Record<string, string>>,
    rpcAvailable: true,
    inserts: 0,
  },
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: authState.user }, error: null }),
    },
    rpc: async (name: string) => {
      if (name !== "complete_pending_school_registration" || !authState.rpcAvailable) {
        return { data: null, error: { message: "function not found" } };
      }
      if (!authState.user) return { data: null, error: { message: "Sign in required" } };
      const existing = authState.schools.find((school) => school.user_id === authState.user?.id);
      if (existing) {
        authState.pending = authState.pending.filter((row) => row.user_id !== authState.user?.id);
        return { data: existing.id, error: null };
      }
      const pending = authState.pending.find((row) => row.user_id === authState.user?.id);
      const meta = parsePendingSchool(authState.user.user_metadata);
      const source = pending
        ? {
            name: pending.name,
            adminName: pending.admin_name,
            phone: pending.phone,
            email: pending.email,
            term: pending.term,
            academicYear: pending.academic_year,
          }
        : meta;
      if (!source) return { data: null, error: null };
      const id = `school-${authState.schools.length + 1}`;
      authState.schools.push({ id, user_id: authState.user.id, name: source.name });
      authState.pending = authState.pending.filter((row) => row.user_id !== authState.user?.id);
      authState.inserts += 1;
      return { data: id, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: (_column: string, value: string) => ({
          maybeSingle: async () => {
            if (table === "schools") {
              const school = authState.schools.find((row) => row.user_id === value) ?? null;
              return { data: school, error: null };
            }
            if (table === "pending_school_registrations") {
              const pending = authState.pending.find((row) => row.user_id === value) ?? null;
              return { data: pending, error: null };
            }
            return { data: null, error: null };
          },
        }),
      }),
      insert: (row: { user_id: string; name: string }) => ({
        select: () => ({
          single: async () => {
            if (authState.schools.some((school) => school.user_id === row.user_id)) {
              return { data: null, error: { message: "duplicate", code: "23505" } };
            }
            const id = `school-${authState.schools.length + 1}`;
            authState.schools.push({ id, user_id: row.user_id, name: row.name });
            authState.inserts += 1;
            return { data: { id }, error: null };
          },
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/auth/platform-role", () => ({
  resolvePlatformAdmin: async ({ email }: { email: string }) => ({
    admin: email === "apexstacksystems@gmail.com",
    serviceConfigured: true,
  }),
}));

const pendingSchool = {
  name: "Apex Academy",
  adminName: "Ama Mensah",
  phone: "0244000000",
  email: "apexstacksystems@gmail.com",
  term: "Term 1",
  academicYear: "2026/2027",
};

beforeEach(() => {
  authState.user = null;
  authState.schools = [];
  authState.pending = [];
  authState.rpcAvailable = true;
  authState.inserts = 0;
});

describe("pending school parsing", () => {
  it("reads nested signup metadata and ignores a client-supplied school id", () => {
    const parsed = parsePendingSchool({
      id: "forged-school",
      school_id: "forged-school",
      pending_school: pendingSchoolMetadata(pendingSchool).pending_school,
    });
    expect(parsed).toEqual(pendingSchool);
    expect(parsed).not.toHaveProperty("id");
  });
});

describe("admin registration", () => {
  it("creates the school for an ADMIN_EMAILS user who lands on admin, not /app", async () => {
    authState.user = {
      id: "admin-1",
      email: "apexstacksystems@gmail.com",
      user_metadata: pendingSchoolMetadata(pendingSchool),
    };
    authState.pending = [
      {
        user_id: "admin-1",
        name: pendingSchool.name,
        admin_name: pendingSchool.adminName,
        phone: pendingSchool.phone,
        email: pendingSchool.email,
        term: pendingSchool.term,
        academic_year: pendingSchool.academicYear,
      },
    ];

    const response = await completeRegistration(
      new Request("http://localhost/api/session/complete-registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId: "forged-school", pending: { ...pendingSchool, id: "forged-school" } }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ hasSchool: true, created: true });
    expect(authState.schools).toEqual([{ id: "school-1", user_id: "admin-1", name: "Apex Academy" }]);

    const again = await completeRegistration(
      new Request("http://localhost/api/session/complete-registration", { method: "POST", body: "{}" }),
    );
    expect(await again.json()).toMatchObject({ hasSchool: true, schoolId: "school-1" });
    expect(authState.schools).toHaveLength(1);
    expect(authState.inserts).toBe(1);

    const me = await sessionMe();
    expect(await me.json()).toMatchObject({ signedIn: true, admin: true, hasSchool: true, schoolId: "school-1" });
  });
});

describe("cross-device confirmation", () => {
  it("creates the school from the server pending row when the confirming browser has no local copy", async () => {
    authState.user = {
      id: "user-2",
      email: "bursar@school.edu.gh",
      user_metadata: pendingSchoolMetadata({ ...pendingSchool, email: "bursar@school.edu.gh" }),
    };
    authState.pending = [
      {
        user_id: "user-2",
        name: "Ridge School",
        admin_name: "Kojo",
        phone: "0202000000",
        email: "bursar@school.edu.gh",
        term: "Term 2",
        academic_year: "2026/2027",
      },
    ];

    const response = await completeRegistration(
      new Request("http://localhost/api/session/complete-registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ hasSchool: true, created: true });
    expect(authState.schools[0]).toMatchObject({ user_id: "user-2", name: "Ridge School" });
    expect(authState.pending).toEqual([]);
  });

  it("falls back to signup metadata when the completion function is not installed yet", async () => {
    authState.rpcAvailable = false;
    authState.user = {
      id: "user-3",
      email: "owner@school.edu.gh",
      user_metadata: pendingSchoolMetadata({ ...pendingSchool, name: "Metadata School", email: "owner@school.edu.gh" }),
    };

    const response = await completeRegistration(
      new Request("http://localhost/api/session/complete-registration", { method: "POST", body: "{}" }),
    );
    expect(await response.json()).toMatchObject({ hasSchool: true });
    expect(authState.schools[0]?.name).toBe("Metadata School");
  });
});
