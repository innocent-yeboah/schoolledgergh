import "server-only";
import { defaultClassFees, DEFAULT_FEEDING_FEE, DEFAULT_TPL_PAYMENT, DEFAULT_TPL_REMINDER } from "@/lib/domain";
import { parsePendingSchool, type PendingSchool } from "@/lib/auth/pending-school";
import { createClient } from "@/lib/supabase/server";

export type CompleteRegistrationResult = {
  schoolId: string | null;
  created: boolean;
  hasSchool: boolean;
};

type SchoolInsert = {
  user_id: string;
  name: string;
  admin_name: string;
  phone: string;
  email: string;
  term: string;
  academic_year: string;
  feeding_fee: number;
  class_fees: Record<string, number>;
  tpl_payment: string;
  tpl_reminder: string;
};

export async function completePendingSchoolRegistration(
  clientPending?: unknown,
): Promise<CompleteRegistrationResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { schoolId: null, created: false, hasSchool: false };
  }

  const userId = data.user.id;
  try {
    const accepted = await supabase.rpc("accept_school_invite");
    if (!accepted.error && typeof accepted.data === "string" && accepted.data) {
      try {
        const { logPlatformEvent } = await import("@/lib/events/log");
        await logPlatformEvent({
          eventType: "staff_joined",
          actorUserId: userId,
          actorEmail: data.user.email ?? "",
          schoolId: accepted.data,
          summary: "A staff member joined the school.",
        });
      } catch {
        // Joining still succeeds if the activity log is unavailable.
      }
      return { schoolId: accepted.data, created: false, hasSchool: true };
    }
  } catch {
    // Older databases may not have staff invites yet.
  }

  const existing = await findSchoolId(supabase, userId);
  if (existing) {
    await forgetPending(supabase);
    return { schoolId: existing, created: false, hasSchool: true };
  }

  try {
    const rpc = await supabase.rpc("complete_pending_school_registration");
    if (!rpc.error && typeof rpc.data === "string" && rpc.data) {
      return { schoolId: rpc.data, created: true, hasSchool: true };
    }
  } catch {
    // Older databases may not have the completion function yet.
  }

  const afterRpc = await findSchoolId(supabase, userId);
  if (afterRpc) {
    await forgetPending(supabase);
    return { schoolId: afterRpc, created: false, hasSchool: true };
  }

  const pending =
    (await readServerPending(supabase, userId)) ??
    parsePendingSchool(data.user.user_metadata) ??
    parsePendingSchool(clientPending);

  if (!pending) {
    return { schoolId: null, created: false, hasSchool: false };
  }

  const inserted = await insertOwnSchool(supabase, userId, pending, data.user.email ?? "");
  if (inserted) {
    await forgetPending(supabase);
    return { schoolId: inserted, created: true, hasSchool: true };
  }

  const raced = await findSchoolId(supabase, userId);
  return { schoolId: raced, created: false, hasSchool: Boolean(raced) };
}

async function findSchoolId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<string | null> {
  const membership = await supabase.from("school_members").select("school_id").eq("user_id", userId).maybeSingle();
  if (!membership.error && membership.data?.school_id) return membership.data.school_id as string;
  const { data, error } = await supabase.from("schools").select("id").eq("user_id", userId).maybeSingle();
  if (error || !data?.id) return null;
  return data.id as string;
}

async function readServerPending(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<PendingSchool | null> {
  const { data, error } = await supabase
    .from("pending_school_registrations")
    .select("name, admin_name, phone, email, term, academic_year")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return parsePendingSchool(data);
}

async function insertOwnSchool(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  pending: PendingSchool,
  sessionEmail: string,
): Promise<string | null> {
  const row: SchoolInsert = {
    user_id: userId,
    name: pending.name,
    admin_name: pending.adminName,
    phone: pending.phone,
    email: pending.email || sessionEmail,
    term: pending.term,
    academic_year: pending.academicYear,
    feeding_fee: DEFAULT_FEEDING_FEE,
    class_fees: defaultClassFees(),
    tpl_payment: DEFAULT_TPL_PAYMENT,
    tpl_reminder: DEFAULT_TPL_REMINDER,
  };
  const { data, error } = await supabase.from("schools").insert(row).select("id").single();
  if (!error && data?.id) return data.id as string;
  if (error && (error.code === "23505" || /duplicate|unique/i.test(error.message))) {
    return findSchoolId(supabase, userId);
  }
  return null;
}

async function forgetPending(supabase: Awaited<ReturnType<typeof createClient>>): Promise<void> {
  try {
    await supabase.rpc("complete_pending_school_registration");
  } catch {
    // The school already exists. Clearing the pending row is best-effort.
  }
}
