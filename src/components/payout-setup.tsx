"use client";

import { useEffect, useState } from "react";
import { Button, Card, Field, SelectInput, TextInput } from "@/components/ui";
import { useLedger } from "@/context/ledger";
import { confirmDemoPayout, DEMO_GHANA_BANKS, readDemoPayout, resolveDemoAccount } from "@/lib/demo/payout";
import { emptyPayout, payoutStatusLabel, type SchoolPayout } from "@/lib/paystack/payout";

type Bank = { name: string; code: string };

export function PayoutSetup() {
  const ledger = useLedger();
  const school = ledger.school;
  const demo = ledger.mode === "demo";
  const [liveConfigured, setLiveConfigured] = useState(false);
  const [liveMessage, setLiveMessage] = useState<string | null>(null);
  const [livePayout, setLivePayout] = useState<SchoolPayout>(() => emptyPayout(school?.id ?? "school"));
  const [demoPayout, setDemoPayout] = useState<SchoolPayout>(() => emptyPayout("demo-school"));
  const [liveBanks, setLiveBanks] = useState<Bank[]>([]);
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolvedName, setResolvedName] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!school || demo) return;
    let cancelled = false;
    Promise.all([
      fetch("/api/payouts").then(async (response) => ({ ok: response.ok, body: await response.json() })),
      fetch("/api/payouts/banks").then(async (response) => ({ ok: response.ok, body: await response.json() })),
    ])
      .then(([status, bankList]) => {
        if (cancelled) return;
        if (status.ok) {
          setLiveConfigured(Boolean(status.body.configured));
          setLiveMessage(status.body.message ?? null);
          if (status.body.payout) setLivePayout(status.body.payout as SchoolPayout);
        } else {
          setError(status.body.error || "Payout status could not be loaded.");
        }
        if (bankList.ok) setLiveBanks((bankList.body.banks as Bank[]) ?? []);
        else if (bankList.body?.error) setLiveMessage(bankList.body.error);
      })
      .catch(() => {
        if (!cancelled) setError("Payout status could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [demo, school]);

  useEffect(() => {
    if (!demo) return;
    const frame = window.requestAnimationFrame(() => {
      const stored = readDemoPayout();
      setDemoPayout(stored);
      setBankCode((current) => current || stored.bankCode);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [demo]);

  if (!school) return null;

  const configured = demo || liveConfigured;
  const message = demo
    ? "Demo mode does not create a real Paystack subaccount. This walkthrough stays on this device."
    : liveMessage;
  const payout = demo ? demoPayout : livePayout;
  const banks = demo ? DEMO_GHANA_BANKS : liveBanks;
  const canManage = ledger.canEditSettings;
  const verified = payout.status === "verified";

  return (
    <Card title="Online fee payouts" className="lg:col-span-2">
      <p className="mb-3 text-sm text-ink-700">
        Parent Paystack payments settle to this school&apos;s bank account. SchoolLedger never holds the money.
        Ghana settlement uses a bank account. Mobile Money settlement is not offered.
      </p>
      <p className="mb-3 text-sm">
        Status: <strong>{payoutStatusLabel(payout.status)}</strong>
        {payout.accountName ? ` · ${payout.accountName}` : ""}
        {payout.bankName ? ` · ${payout.bankName}` : ""}
        {payout.accountNumberMasked ? ` · ${payout.accountNumberMasked}` : ""}
      </p>
      {payout.lastError ? <p className="mb-3 text-sm font-semibold text-clay-700">{payout.lastError}</p> : null}
      {!configured ? (
        <p className="rounded-2xl bg-gold-100 px-4 py-3 text-sm text-ink-700">{message || "Online payments not configured."}</p>
      ) : null}
      {configured && message ? <p className="mb-3 text-sm text-ink-400">{message}</p> : null}
      {!canManage ? (
        <p className="text-sm text-ink-700">Only the owner can change the payout account. You can see the current status.</p>
      ) : null}
      {canManage && configured ? (
        <form
          className="mt-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError("");
            try {
              if (!resolvedName) throw new Error("Resolve the account name before saving.");
              if (!confirmed) throw new Error("Tick the confirmation that this account belongs to the school.");
              if (ledger.mode === "demo") {
                const bank = banks.find((item) => item.code === bankCode);
                setDemoPayout(confirmDemoPayout({
                  bankCode,
                  bankName: bank?.name ?? "",
                  accountNumber,
                  accountName: resolvedName,
                }));
                setAccountNumber("");
                setConfirmed(false);
                return;
              }
              const response = await fetch("/api/payouts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ bankCode, accountNumber, confirmed }),
              });
              const body = await response.json();
              if (!response.ok) throw new Error(body.error || "The payout account was not saved.");
              setLivePayout(body.payout as SchoolPayout);
              setAccountNumber("");
              setConfirmed(false);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "The payout account was not saved.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Settlement bank">
            <SelectInput value={bankCode} onChange={(event) => { setBankCode(event.target.value); setResolvedName(""); }} required>
              <option value="">Choose a Ghana bank</option>
              {banks.map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="Account number">
            <TextInput inputMode="numeric" value={accountNumber} onChange={(event) => { setAccountNumber(event.target.value); setResolvedName(""); }} required />
          </Field>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                if (ledger.mode === "demo") {
                  const name = resolveDemoAccount(accountNumber);
                  if (!name) throw new Error("Paystack could not resolve that account name.");
                  setResolvedName(name);
                  return;
                }
                const response = await fetch("/api/payouts/resolve", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ bankCode, accountNumber }),
                });
                const body = await response.json();
                if (!response.ok) throw new Error(body.error || "Paystack could not resolve that account name.");
                setResolvedName(body.accountName as string);
              } catch (caught) {
                setResolvedName("");
                setError(caught instanceof Error ? caught.message : "Paystack could not resolve that account name.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Check account name
          </Button>
          {resolvedName ? (
            <p className="mt-3 rounded-2xl bg-mint-50 px-4 py-3 text-sm">
              Paystack resolved this account as <strong>{resolvedName}</strong>. Confirm it belongs to {school.name}.
            </p>
          ) : null}
          <label className="mt-3 flex min-h-12 items-start gap-3 text-sm">
            <input className="mt-1" type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            <span>I confirm this bank account belongs to {school.name} and should receive parent fee payments.</span>
          </label>
          {error ? <p role="alert" className="mt-2 text-sm font-semibold text-clay-700">{error}</p> : null}
          <Button type="submit" className="mt-3" disabled={busy || !resolvedName || !confirmed}>
            {verified ? "Update payout account" : "Save payout account"}
          </Button>
        </form>
      ) : null}
      {error && !(canManage && configured) ? <p role="alert" className="mt-2 text-sm font-semibold text-clay-700">{error}</p> : null}
    </Card>
  );
}
