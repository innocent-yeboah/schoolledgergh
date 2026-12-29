import { NextResponse } from "next/server";
import { listGhanaSettlementBanks } from "@/lib/paystack/banks";
import { ONLINE_PAYMENTS_NOT_CONFIGURED } from "@/lib/paystack/payout";
import { loadMembership } from "@/lib/staff/membership";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET() {
  let supabase;
  try {
    supabase = await createClient();
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Supabase is not configured." }, { status: 503 });
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const membership = await loadMembership(supabase, data.user.id);
  if (!membership) return NextResponse.json({ error: "Create your school first." }, { status: 400 });

  const banks = await listGhanaSettlementBanks();
  if (!banks.ok) {
    const status = banks.error === ONLINE_PAYMENTS_NOT_CONFIGURED ? 200 : 502;
    return NextResponse.json({ banks: [], error: banks.error, configured: false }, { status });
  }
  return NextResponse.json({ banks: banks.banks, configured: true });
}
