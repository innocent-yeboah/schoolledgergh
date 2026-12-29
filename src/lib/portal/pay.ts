import "server-only";

import { initializePaymentLink, readPaystackEnv } from "@/lib/paystack/adapter";
import { verifiedSubaccountForSchool } from "@/lib/paystack/load-payout";
import { ONLINE_PAYMENTS_NOT_CONFIGURED, PAYOUT_NOT_READY } from "@/lib/paystack/payout";
import { createPaystackReference, receiptEmail } from "@/lib/paystack/reference";
import { loadPortalView, paystackReady } from "@/lib/portal/lookup";
import { momoFallback, validatePortalPayAmount } from "@/lib/portal/snapshot";
import { hashPortalToken, isPortalToken } from "@/lib/portal/token";
import type { PortalPayResult } from "@/lib/portal/types";
import { createServiceClient } from "@/lib/supabase/service";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function startPortalPayment(input: {
  token: string;
  amount: unknown;
  origin: string;
  fetchImpl?: FetchLike;
}): Promise<PortalPayResult> {
  const view = await loadPortalView(input.token);
  if (!view) throw new Error("This link is not valid.");
  const amount = validatePortalPayAmount(view.balance, input.amount ?? view.balance);

  if (!paystackReady()) {
    return { kind: "fallback", ...momoFallback(view, amount, ONLINE_PAYMENTS_NOT_CONFIGURED) };
  }
  if (!view.paystackEnabled) {
    return { kind: "fallback", ...momoFallback(view, amount, PAYOUT_NOT_READY) };
  }

  const checkout = await createPortalCheckout({
    token: input.token,
    amount,
    origin: input.origin,
    fetchImpl: input.fetchImpl,
  });
  if (!checkout) {
    return { kind: "fallback", ...momoFallback(view, amount, PAYOUT_NOT_READY) };
  }
  return checkout;
}

async function createPortalCheckout(input: {
  token: string;
  amount: number;
  origin: string;
  fetchImpl?: FetchLike;
}): Promise<Extract<PortalPayResult, { kind: "checkout" }> | null> {
  if (!isPortalToken(input.token)) return null;
  const service = createServiceClient();
  if (!service) return null;

  const linkResult = await service
    .from("parent_portal_links")
    .select("school_id, user_id, student_id, revoked_at, expires_at")
    .eq("token_hash", hashPortalToken(input.token))
    .maybeSingle();
  if (linkResult.error || !linkResult.data || linkResult.data.revoked_at) return null;
  if (linkResult.data.expires_at && new Date(linkResult.data.expires_at).getTime() <= Date.now()) return null;

  const subaccount = await verifiedSubaccountForSchool(service, linkResult.data.school_id as string);
  if (!subaccount) return null;

  const [schoolResult, studentResult] = await Promise.all([
    service.from("schools").select("id, email, user_id").eq("id", linkResult.data.school_id).maybeSingle(),
    service
      .from("students")
      .select("id, first_name, last_name, parent_email, archived_at")
      .eq("id", linkResult.data.student_id)
      .eq("school_id", linkResult.data.school_id)
      .maybeSingle(),
  ]);
  if (schoolResult.error || studentResult.error || !schoolResult.data || !studentResult.data) return null;
  if (studentResult.data.archived_at) return null;

  const email = receiptEmail(studentResult.data.parent_email ?? "", schoolResult.data.email ?? "");
  if (!email) return null;

  const pending = await service
    .from("payment_links")
    .select("reference, authorization_url, amount, subaccount_code")
    .eq("student_id", studentResult.data.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(5);
  const existing = (pending.data ?? []).find((row) => {
    const amount = Number(row.amount);
    return row.authorization_url && row.subaccount_code === subaccount && Math.abs(amount - input.amount) <= 0.001;
  });
  if (existing?.authorization_url) {
    return { kind: "checkout", url: existing.authorization_url, reference: existing.reference, amount: input.amount };
  }

  const reference = createPaystackReference();
  const created = await initializePaymentLink(
    {
      email,
      amountCedis: input.amount,
      reference,
      callbackUrl: `${input.origin}/p/${encodeURIComponent(input.token)}`,
      studentId: studentResult.data.id,
      schoolId: schoolResult.data.id,
      studentName: `${studentResult.data.first_name} ${studentResult.data.last_name}`.trim(),
      subaccount,
    },
    readPaystackEnv(),
    input.fetchImpl,
  );
  if (!created.ok) return null;

  const inserted = await service.from("payment_links").insert({
    school_id: schoolResult.data.id,
    user_id: schoolResult.data.user_id,
    student_id: studentResult.data.id,
    reference: created.reference,
    amount: input.amount,
    authorization_url: created.url,
    status: "pending",
    subaccount_code: subaccount,
  });
  if (inserted.error) return null;
  return { kind: "checkout", url: created.url, reference: created.reference, amount: input.amount };
}
