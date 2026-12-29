import { BrandLockup } from "@/components/brand-logo";

export function PortalInvalid() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <BrandLockup size={32} nameClassName="font-display text-base font-semibold text-forest-900" />
      <h1 className="mt-3 font-display text-3xl font-semibold">This link is not valid.</h1>
      <p className="mt-3 text-sm text-ink-700">Ask the school bursar to send a new parent fee page. This page does not say whether a link was used before.</p>
    </main>
  );
}
