"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PortalInvalid } from "@/components/portal-invalid";
import { portalReceiptShareText } from "@/lib/portal/messages";
import { portalPath } from "@/lib/portal/paths";
import { demoModeEnabled } from "@/lib/mode";
import { demoPortalSnapshot } from "@/lib/portal/demo-store";
import { DemoLedger } from "@/lib/demo/store";
import type { PortalPayment, PortalView } from "@/lib/portal/types";
import { formatCedis, formatDate } from "@/lib/format";
import { whatsAppShareLink } from "@/lib/phone";

export function ParentReceipt({ token, paymentId }: { token: string; paymentId: string }) {
  const [view, setView] = useState<PortalView | null>(null);
  const [payment, setPayment] = useState<PortalPayment | null>(null);
  const [invalid, setInvalid] = useState(false);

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
        const found = body?.view
          ? [...body.view.payments, ...body.view.earlierPayments].find((row) => row.id === paymentId) ?? null
          : null;
        if (!response.ok || !body?.view || !found) {
          const demo = readDemoReceipt(token, paymentId);
          if (demo) {
            setView(demo.view);
            setPayment(demo.payment);
            return;
          }
          setInvalid(true);
          return;
        }
        setView(body.view);
        setPayment(found);
      })
      .catch(() => {
        if (cancelled) return;
        const demo = readDemoReceipt(token, paymentId);
        if (demo) {
          setView(demo.view);
          setPayment(demo.payment);
          return;
        }
        setInvalid(true);
      });
    return () => {
      cancelled = true;
    };
  }, [paymentId, token]);

  if (invalid) return <PortalInvalid />;
  if (!view || !payment) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
        <p className="text-sm text-ink-400">Opening the receipt…</p>
      </main>
    );
  }

  const share = portalReceiptShareText(view, payment);

  return (
    <main className="mx-auto min-h-dvh max-w-md bg-mint-50 px-4 py-6 print:bg-white print:px-0">
      <article className="rounded-3xl border border-mint-200 bg-white p-6 shadow-sm print:rounded-none print:border-0 print:shadow-none">
        <p className="font-mono text-[11px] font-semibold tracking-wide text-ink-400 uppercase">Fee receipt</p>
        <h1 className="mt-2 font-display text-3xl font-semibold">{view.schoolName}</h1>
        <p className="mt-4 font-display text-4xl font-semibold text-forest-800">{formatCedis(payment.amount)}</p>
        <dl className="mt-5 grid gap-3 text-sm">
          <div><dt className="text-ink-400">Student</dt><dd className="font-semibold">{view.studentName} · {view.className}</dd></div>
          <div><dt className="text-ink-400">Date</dt><dd className="font-semibold">{formatDate(payment.paidOn)}</dd></div>
          <div><dt className="text-ink-400">Method</dt><dd className="font-semibold">{payment.method}</dd></div>
          <div><dt className="text-ink-400">Reference</dt><dd className="font-mono font-semibold">{payment.txnId}</dd></div>
          <div><dt className="text-ink-400">Receipt number</dt><dd className="font-mono font-semibold">{payment.receiptNo}</dd></div>
          <div><dt className="text-ink-400">Term</dt><dd className="font-semibold">{payment.term} · {payment.academicYear}</dd></div>
        </dl>
      </article>
      <div className="mt-4 grid gap-2 print:hidden">
        <button type="button" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-forest-800 font-semibold text-white" onClick={() => window.print()}>
          Print or save PDF
        </button>
        <a
          href={whatsAppShareLink(share)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#128C4A] font-semibold text-white"
        >
          Share on WhatsApp
        </a>
        <Link href={portalPath(token)} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-mint-200 bg-white font-semibold">
          Back to fee page
        </Link>
      </div>
    </main>
  );
}

function readDemoReceipt(tokenValue: string, id: string) {
  if (!demoModeEnabled()) return null;
  try {
    const snapshot = demoPortalSnapshot(tokenValue, new DemoLedger().load());
    if (!snapshot) return null;
    const found = [...snapshot.payments, ...snapshot.earlierPayments].find((row) => row.id === id) ?? null;
    if (!found) return null;
    return { view: { ...snapshot, paystackEnabled: false }, payment: found };
  } catch {
    return null;
  }
}
