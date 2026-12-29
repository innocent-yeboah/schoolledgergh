import { NextResponse } from "next/server";
import { resolveSchoolAccount } from "@/lib/paystack/save-payout";
import { requireOwner } from "@/lib/staff/membership";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let supabase;
  try {
    supabase = await createClient();
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Supabase is not configured." }, { status: 503 });
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    await requireOwner(supabase, data.user.id);
  } catch (caught) {
    return NextResponse.json({ error: caught instanceof Error ? caught.message : "Only the owner can change the school payout account." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const resolved = await resolveSchoolAccount({
    bankCode: typeof body?.bankCode === "string" ? body.bankCode : "",
    accountNumber: typeof body?.accountNumber === "string" ? body.accountNumber : "",
  });
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: 400 });
  return NextResponse.json(resolved);
}
