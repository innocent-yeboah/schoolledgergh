import Link from "next/link";
import type { ReactNode } from "react";

export function LegalPage({
  title,
  otherHref,
  otherLabel,
  children,
}: {
  title: string;
  otherHref: string;
  otherLabel: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto min-h-dvh max-w-2xl px-5 py-10">
      <p className="font-mono text-xs font-semibold tracking-wide text-ink-400 uppercase">SchoolLedger GH</p>
      <h1 className="mt-2 font-display text-4xl font-semibold text-forest-900">{title}</h1>
      <p className="mt-2 text-sm text-ink-400">Operated by ApexStack Systems, Accra, Ghana. Updated 28 December 2026.</p>
      <div className="mt-8 space-y-6 text-base leading-7 text-ink-700">{children}</div>
      <p className="mt-10 flex flex-wrap gap-3 text-sm font-semibold text-forest-900">
        <Link href="/login" className="underline-offset-4 hover:underline">Back to sign in</Link>
        <Link href={otherHref} className="underline-offset-4 hover:underline">{otherLabel}</Link>
      </p>
    </main>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-display text-2xl font-semibold text-forest-900">{title}</h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}
