"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { PortalInvalid } from "@/components/portal-invalid";
import { portalStatusLabel } from "@/lib/portal/snapshot";
import { demoModeEnabled } from "@/lib/mode";
import { demoPortalSnapshot } from "@/lib/portal/demo-store";
import { portalReceiptPath } from "@/lib/portal/paths";
import { DemoLedger } from "@/lib/demo/store";
import type { PortalPayResult, PortalView } from "@/lib/portal/types";
import { formatCedis, formatDate } from "@/lib/format";

export function ParentPortal({ token }: { token: string }) {
  const [view, setView] = useState<PortalView | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState("");
  const [payError, setPayError] = useState("");
  const [pending, setPending] = useState(false);
  const [fallback, setFallback] = useState<Extract<PortalPayResult, { kind: "fallback" }> | null>(null);
  const [showEarlier, setShowEarlier] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/portal/view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { view?: PortalView } | null;
        if (cancelled) return;
        if (!response.ok || !body?.view) {
          const demo = readDemoView(token);
          if (demo) {
            setView({ ...demo, paystackEnabled: false });
            setAmount(demo.balance > 0 ? demo.balance.toFixed(2) : "");
            return;
          }
          setInvalid(true);
          return;
        }
        setView(body.view);
        setAmount(body.view.balance > 0 ? body.view.balance.toFixed(2) : "");
      })
      .catch(() => {
        if (cancelled) return;
        const demo = readDemoView(token);
        if (demo) {
          setView({ ...demo, paystackEnabled: false });
          setAmount(demo.balance > 0 ? demo.balance.toFixed(2) : "");
          return;
        }
        setInvalid(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const earlierGroups = useMemo(() => groupEarlier(view?.earlierPayments ?? []), [view]);

  if (loading) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
        <p className="text-sm text-ink-400">Opening the fee page…</p>
      </main>
    );
  }
  if (invalid || !view) return <PortalInvalid />;

  return (
    <main className="mx-auto min-h-dvh max-w-md bg-mint-50 px-4 py-6">
      <header className="rounded-3xl bg-forest-900 px-5 py-6 text-white">
        <div className="flex items-center gap-2.5">
          <BrandLogo size={32} />
          <p className="font-display text-sm font-semibold text-white">SchoolLedger GH</p>
        </div>
        <p className="mt-3 font-mono text-[11px] font-semibold tracking-wide text-white/70 uppercase">Parent fee page</p>
        <h1 className="mt-2 font-display text-3xl font-semibold">{view.schoolName}</h1>
        {view.schoolMotto ? <p className="mt-1 text-sm text-white/75">{view.schoolMotto}</p> : null}
        <p className="mt-4 text-lg font-semibold">{view.studentName}</p>
        <p className="text-sm text-white/75">{view.className} · {view.term} · {view.academicYear}</p>
      </header>

      <section className="mt-4 rounded-3xl border border-mint-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] font-semibold tracking-wide text-ink-400 uppercase">This term</p>
            <p className="mt-1 font-display text-3xl font-semibold">{formatCedis(view.balance)}</p>
            <p className="text-sm text-ink-400">Balance remaining</p>
          </div>
          <StatusPill status={view.status} />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-2xl bg-mint-50 p-3"><dt className="text-ink-400">Fee due</dt><dd className="font-semibold">{formatCedis(view.termFee)}</dd></div>
          <div className="rounded-2xl bg-mint-50 p-3"><dt className="text-ink-400">Amount paid</dt><dd className="font-semibold">{formatCedis(view.amountPaid)}</dd></div>
        </dl>
      </section>

      {view.balance > 0.001 ? (
        <section className="mt-4 rounded-3xl border border-mint-200 bg-white p-5 shadow-sm">
          <h2 className="font-display text-2xl font-semibold">{view.paystackEnabled ? "Pay online" : "Pay by MoMo or cash"}</h2>
          <p className="mt-1 text-sm text-ink-400">
            {view.paystackEnabled
              ? "Pay the full balance or a smaller amount. The money goes to the school's Paystack account, not to SchoolLedger. The payment is recorded after Paystack confirms it."
              : "Online Paystack checkout is not available for this school. Use the MoMo or cash instructions and include the payment reference."}
          </p>
          <label className="mt-4 block text-sm font-semibold">
            Amount (GH₵)
            <input
              className="mt-1 min-h-12 w-full rounded-xl border border-mint-200 px-3"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          {payError ? <p role="alert" className="mt-2 text-sm font-semibold text-clay-700">{payError}</p> : null}
          <button
            type="button"
            className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-forest-800 font-semibold text-white"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              setPayError("");
              try {
                const demo = readDemoView(token);
                if (demo) {
                  const payAmount = Number(amount);
                  if (!Number.isFinite(payAmount) || payAmount <= 0) throw new Error("Enter an amount greater than zero.");
                  if (payAmount > demo.balance + 0.001) throw new Error("That amount is higher than the outstanding balance.");
                  setFallback({
                    kind: "fallback",
                    momoNumber: demo.momoNumber,
                    momoMerchantName: demo.momoMerchantName || demo.schoolName,
                    payRef: demo.payRef,
                    amount: payAmount,
                    schoolName: demo.schoolName,
                    missingMomoDetails: !demo.momoNumber.trim(),
                    cashNote: `Or pay cash at ${demo.schoolName} and ask for a receipt.`,
                    reason: "Pay by Mobile Money or cash.",
                  });
                  return;
                }
                const response = await fetch("/api/portal/pay", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ token, amount: Number(amount) }),
                  cache: "no-store",
                });
                const body = (await response.json().catch(() => null)) as (PortalPayResult & { error?: string }) | null;
                if (!response.ok || !body || body.error) {
                  throw new Error(body?.error || "This link is not valid.");
                }
                if (body.kind === "checkout") {
                  window.location.href = body.url;
                  return;
                }
                setFallback(body);
              } catch (error) {
                setPayError(error instanceof Error ? error.message : "The payment could not be started.");
              } finally {
                setPending(false);
              }
            }}
          >
            {pending ? "Please wait…" : view.paystackEnabled ? "Pay online" : "Show payment instructions"}
          </button>
          {fallback ? <FallbackCard fallback={fallback} /> : null}
        </section>
      ) : (
        <section className="mt-4 rounded-3xl border border-mint-200 bg-white p-5 text-sm shadow-sm">
          This term is paid in full. You can still open a receipt for each payment below.
        </section>
      )}

      <section className="mt-4 rounded-3xl border border-mint-200 bg-white p-5 shadow-sm">
        <h2 className="font-display text-2xl font-semibold">Payments this term</h2>
        {view.payments.length ? (
          <ul className="mt-3 divide-y divide-mint-100">
            {view.payments.map((payment) => (
              <li key={payment.id} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{formatCedis(payment.amount)}</p>
                    <p className="text-sm text-ink-400">{formatDate(payment.paidOn)} · {payment.method}</p>
                    <p className="font-mono text-xs text-ink-400">{payment.txnId}</p>
                  </div>
                  <Link href={portalReceiptPath(token, payment.id)} className="text-sm font-semibold text-forest-800">Receipt</Link>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-ink-400">No payments have been recorded for this term yet.</p>}
      </section>

      {view.earlierPayments.length ? (
        <section className="mt-4 rounded-3xl border border-mint-200 bg-white p-5 shadow-sm">
          <button type="button" className="flex min-h-12 w-full items-center justify-between font-semibold" onClick={() => setShowEarlier((value) => !value)}>
            Earlier terms
            <span className="text-sm text-ink-400">{showEarlier ? "Hide" : "Show"}</span>
          </button>
          {showEarlier ? (
            <div className="mt-3 grid gap-4">
              {earlierGroups.map((group) => (
                <div key={group.label}>
                  <p className="font-mono text-[11px] font-semibold tracking-wide text-ink-400 uppercase">{group.label}</p>
                  <ul className="mt-2 divide-y divide-mint-100">
                    {group.payments.map((payment) => (
                      <li key={payment.id} className="flex items-start justify-between gap-3 py-3">
                        <div>
                          <p className="font-semibold">{formatCedis(payment.amount)}</p>
                          <p className="text-sm text-ink-400">{formatDate(payment.paidOn)} · {payment.method}</p>
                          <p className="font-mono text-xs text-ink-400">{payment.txnId}</p>
                        </div>
                        <Link href={portalReceiptPath(token, payment.id)} className="text-sm font-semibold text-forest-800">Receipt</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <p className="mt-6 text-center text-xs text-ink-400">
        This page is private to {view.studentName}. It does not show other students.
        {view.schoolPhone ? ` Help: ${view.schoolPhone}.` : ""}
      </p>
    </main>
  );
}

function FallbackCard({ fallback }: { fallback: Extract<PortalPayResult, { kind: "fallback" }> }) {
  return (
    <div className="mt-4 rounded-2xl bg-mint-50 p-4 text-sm" data-testid="momo-fallback">
      <p className="font-semibold">Pay {formatCedis(fallback.amount)} by Mobile Money or cash</p>
      {fallback.reason ? <p className="mt-2">{fallback.reason}</p> : null}
      {fallback.missingMomoDetails ? (
        <p className="mt-2">The school has not saved a MoMo number yet. Ask the bursar for the number, and include this reference:</p>
      ) : (
        <>
          <p className="mt-2">Send the money to:</p>
          <p className="mt-1 font-display text-2xl font-semibold">{fallback.momoNumber}</p>
          <p className="text-ink-700">{fallback.momoMerchantName}</p>
        </>
      )}
      <p className="mt-3">Include this reference so the bursar can match your payment:</p>
      <p className="mt-1 font-mono text-lg font-semibold">{fallback.payRef}</p>
      {fallback.cashNote ? <p className="mt-3">{fallback.cashNote}</p> : null}
    </div>
  );
}

function StatusPill({ status }: { status: PortalView["status"] }) {
  const styles = {
    paid: "bg-mint-200 text-forest-900",
    partial: "bg-gold-100 text-gold-600",
    owing: "bg-clay-100 text-clay-700",
  }[status];
  return <span className={`rounded-full px-3 py-1 font-mono text-[11px] font-bold ${styles}`}>{portalStatusLabel(status)}</span>;
}

function readDemoView(token: string) {
  if (!demoModeEnabled() || typeof window === "undefined") return null;
  try {
    return demoPortalSnapshot(token, new DemoLedger().load());
  } catch {
    return null;
  }
}

function groupEarlier(payments: PortalView["earlierPayments"]) {
  const groups = new Map<string, PortalView["earlierPayments"]>();
  for (const payment of payments) {
    const label = `${payment.term} · ${payment.academicYear}`;
    groups.set(label, [...(groups.get(label) ?? []), payment]);
  }
  return [...groups.entries()].map(([label, rows]) => ({ label, payments: rows }));
}
