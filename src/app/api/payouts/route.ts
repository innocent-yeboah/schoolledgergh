import { NextResponse } from "next/server";
import { payoutSetupState, saveSchoolPayout } from "@/lib/paystack/save-payout";
import { loadMembership, requireOwner } from "@/lib/staff/membership";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { recordAppError } from "@/lib/events/errors";

export const runtime = "nodejs";

export async function GET() {
  const auth = await signedInClient();
  if (auth instanceof NextResponse) return auth;
  const membership = await loadMembership(auth.supabase, auth.userId);
  if (!membership) return NextResponse.json({ error: "Create your school first." }, { status: 400 });
  try {
    const state = await payoutSetupState({ supabase: auth.supabase, schoolId: membership.schoolId });
    return NextResponse.json({
      ...state,
      canManage: membership.role === "owner",
      role: membership.role,
    });
  } catch (error) {
    await recordAppError({ source: "school-payout", path: "/api/payouts", message: error });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Payout status could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await signedInClient();
  if (auth instanceof NextResponse) return auth;
  let membership;
  try {
    membership = await requireOwner(auth.supabase, auth.userId);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Only the owner can change the school payout account." }, { status: 403 });
  }

  const service = createServiceClient();
  if (!service) {
    return NextResponse.json({ error: "The server secret key is not configured, so the payout account was not saved." }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const school = await auth.supabase.from("schools").select("id, name, email, phone").eq("id", membership.schoolId).maybeSingle();
  if (school.error) return NextResponse.json({ error: school.error.message }, { status: 500 });
  if (!school.data) return NextResponse.json({ error: "Create your school first." }, { status: 400 });

  const saved = await saveSchoolPayout({
    service,
    schoolId: membership.schoolId,
    schoolName: school.data.name ?? "",
    schoolEmail: school.data.email ?? "",
    schoolPhone: school.data.phone ?? "",
    actorUserId: auth.userId,
    actorEmail: auth.email,
    bankCode: typeof body?.bankCode === "string" ? body.bankCode : "",
    accountNumber: typeof body?.accountNumber === "string" ? body.accountNumber : "",
    confirmed: body?.confirmed === true,
  });
  if (!saved.ok) {
    return NextResponse.json({ error: saved.error, payout: saved.payout ?? null }, { status: 400 });
  }
  return NextResponse.json({ payout: saved.payout, configured: true });
}

async function signedInClient(): Promise<{ supabase: Awaited<ReturnType<typeof createClient>>; userId: string; email: string } | NextResponse> {
  let supabase;
  try {
    supabase = await createClient();
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Supabase is not configured." }, { status: 503 });
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  return { supabase, userId: data.user.id, email: data.user.email ?? "" };
}
