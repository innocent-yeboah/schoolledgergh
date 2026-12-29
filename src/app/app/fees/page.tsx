"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, Card, EmptyState, Field, Modal, SelectInput, TextInput } from "@/components/ui";
import { useLedger } from "@/context/ledger";
import { downloadCsv } from "@/lib/csv";
import { DEFAULT_TPL_PAYMENT, PAYMENT_METHODS, annotatePayments, fillTemplate, paymentTemplateVars, studentName } from "@/lib/domain";
import { createTxnId, formatCedis, formatDate, todayISO } from "@/lib/format";
import { whatsAppLink } from "@/lib/phone";
import type { SchoolMember } from "@/lib/staff/roles";

function staffName(members: SchoolMember[], userId: string | null | undefined): string {
  if (!userId) return "Staff";
  const member = members.find((item) => item.userId === userId);
  return member?.fullName || member?.email || "Staff";
}

export default function FeesRoute() {
  return (
    <Suspense fallback={<p>Loading fees…</p>}>
      <FeesPage />
    </Suspense>
  );
}

function FeesPage() {
  const ledger = useLedger();
  const params = useSearchParams();
  const preset = params.get("student") ?? "";
  const [studentId, setStudentId] = useState(preset);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [paidOn, setPaidOn] = useState(todayISO());
  const [txnId, setTxnId] = useState("");
  const [notes, setNotes] = useState("");
  const [receipt, setReceipt] = useState<{ amount: number; txnId: string; method: string; paidOn: string; studentId: string; balanceAfter: number } | null>(null);
  const student = ledger.students.find((item) => item.id === studentId && !item.archivedAt) ?? null;
  const archivedPreset = ledger.students.find((item) => item.id === studentId && item.archivedAt) ?? null;
  const parsedAmount = Number(amount);
  const previewTxn = txnId.trim() || "Generated on save";
  const balanceAfter = student && Number.isFinite(parsedAmount) ? student.balance - parsedAmount : null;
  const [earlierTerms, setEarlierTerms] = useState(false);
  const [voiding, setVoiding] = useState<ReturnType<typeof annotatePayments>[number] | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState("");
  const history = useMemo(() => annotatePayments(ledger.students, ledger.payments), [ledger.payments, ledger.students]);
  const scope = ledger.school ? { term: ledger.school.term, academicYear: ledger.school.academicYear } : null;
  const hasEarlierTerms = Boolean(scope && history.some((payment) => payment.term !== scope.term || payment.academicYear !== scope.academicYear));
  const visibleHistory = history.filter((payment) => earlierTerms || !scope || (payment.term === scope.term && payment.academicYear === scope.academicYear));

  return (
    <div className="grid gap-4">
      {ledger.canWrite ? (
      <Link href="/app/momo" className="rounded-2xl border border-mint-200 bg-white p-4 text-sm font-semibold text-forest-800 shadow-sm">
        Import a MoMo statement and match incoming payments
      </Link>
      ) : (
        <p className="rounded-2xl bg-gold-100 px-4 py-3 text-sm text-ink-700">Viewer login: you can review and export payments, but you cannot record or void them.</p>
      )}
      {ledger.canWrite ? (
      <Card title="Record fee payment">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              const payment = await ledger.recordPayment({
                studentId,
                amount: parsedAmount,
                method,
                paidOn,
                txnId: txnId.trim(),
                notes,
              });
              const view = ledger.students.find((item) => item.id === studentId);
              setReceipt({
                amount: payment.amount,
                txnId: payment.txnId,
                method: payment.method,
                paidOn: payment.paidOn,
                studentId,
                balanceAfter: view ? view.balance - payment.amount : 0,
              });
              setAmount("");
              setTxnId("");
              setNotes("");
            } catch {
              // The save error stays on screen.
            }
          }}
        >
          <Field label="Student">
            <SelectInput value={studentId} onChange={(event) => setStudentId(event.target.value)} required>
              <option value="">Select a student</option>
              {ledger.students.filter((item) => !item.archivedAt).map((item) => (
                <option key={item.id} value={item.id} disabled={item.balance <= 0}>
                  {studentName(item)} ({item.className}) {item.balance <= 0 ? "Paid" : `owes ${formatCedis(item.balance)}`}
                </option>
              ))}
            </SelectInput>
          </Field>
          {archivedPreset ? <p className="mb-3 rounded-xl bg-gold-100 p-3 text-sm">This student is archived. Restore them on the Students page before recording a payment.</p> : null}
          {student ? (
            <>
              <div className="mb-3 rounded-xl bg-mint-50 p-3 text-sm">
                <p className="flex justify-between"><span>Term fee</span><strong>{formatCedis(student.termFee)}</strong></p>
                <p className="flex justify-between"><span>Paid from the ledger</span><strong>{formatCedis(student.paid)}</strong></p>
                <p className="flex justify-between border-t border-mint-200 pt-2"><span>Balance</span><strong>{formatCedis(student.balance)}</strong></p>
              </div>
              <MomoLink studentId={student.id} balance={student.balance} />
            </>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Amount (GH₵)"><TextInput inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
            <Field label="Method">
              <SelectInput value={method} onChange={(event) => setMethod(event.target.value)}>
                {PAYMENT_METHODS.map((item) => <option key={item}>{item}</option>)}
              </SelectInput>
            </Field>
          </div>
          <Field label="Date"><TextInput type="date" value={paidOn} onChange={(event) => setPaidOn(event.target.value)} required /></Field>
          <Field label="Transaction ID"><TextInput value={txnId} onChange={(event) => setTxnId(event.target.value)} placeholder="Leave blank to generate one" /></Field>
          <Field label="Note"><TextInput value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional note" /></Field>
          <Button type="submit" className="w-full">Record payment</Button>
        </form>
      </Card>
      ) : null}
      <Card title="Receipt preview">
        {student && parsedAmount > 0 && ledger.school && balanceAfter != null ? (
          <div className="rounded-xl border border-dashed border-mint-200 p-4 text-center">
            <p className="font-mono text-xs tracking-wide text-ink-400 uppercase">{ledger.school.name}</p>
            <p className="font-display text-4xl font-semibold text-forest-800">{formatCedis(parsedAmount)}</p>
            <p className="mt-2 text-sm">{studentName(student)} · {student.className}</p>
            <p className="font-mono text-xs text-ink-400">{previewTxn}</p>
            <p className="mt-2 text-sm">{balanceAfter <= 0 ? "Fully paid" : `Balance after: ${formatCedis(balanceAfter)}`}</p>
            <pre className="mt-4 rounded-xl bg-[#E5DDD5] p-3 text-left text-sm whitespace-pre-wrap">{messageFor(ledger.school, student, parsedAmount, method, paidOn, txnId.trim() || createTxnId(), balanceAfter)}</pre>
          </div>
        ) : <EmptyState title="Nothing to preview" body="Choose a student and enter an amount." />}
      </Card>
      <Card
        title="Payment history"
        action={<Button type="button" variant="ghost" onClick={() => downloadCsv(`payments-${todayISO()}.csv`, [["Student", "ID", "Class", "Amount", "Method", "Transaction", "Date", "Term", "Academic year", "Status", "Void reason", "Balance after", "Note"], ...visibleHistory.map((payment) => [payment.studentName, payment.studentId, payment.className, payment.amount, payment.method, payment.txnId, payment.paidOn, payment.term, payment.academicYear, payment.status, payment.voidReason, payment.balanceAfter, payment.notes])])}>Export CSV</Button>}
      >
        <p className="mb-3 text-sm text-ink-400">
          {scope ? `Showing ${scope.term} · ${scope.academicYear}. Voided payments stay listed and do not count toward the balance.` : "Showing recorded payments."}
        </p>
        {hasEarlierTerms ? (
          <Button type="button" variant="ghost" className="mb-3" onClick={() => setEarlierTerms((value) => !value)}>
            {earlierTerms ? "Show this term only" : "Show earlier terms"}
          </Button>
        ) : null}
        {visibleHistory.length ? (
          <ul className="divide-y divide-mint-100">
            {visibleHistory.map((payment) => {
              const voided = payment.status === "void";
              return (
                <li key={payment.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className={`font-semibold ${voided ? "text-ink-400 line-through" : ""}`}>{payment.studentName}</p>
                      <p className="text-sm text-ink-400">{payment.className} · {payment.method} · {formatDate(payment.paidOn)} · {payment.term} {payment.academicYear}</p>
                      <p className="font-mono text-xs text-ink-400">{payment.txnId}</p>
                      {payment.notes ? <p className="text-sm">{payment.notes}</p> : null}
                      {voided ? <p className="mt-1 text-sm text-clay-700">Void: {payment.voidReason || "No reason recorded"}</p> : null}
                      <p className="text-xs text-ink-400">Recorded by {staffName(ledger.members, payment.recordedBy)}{voided && payment.voidedBy ? ` · Voided by ${staffName(ledger.members, payment.voidedBy)}` : ""}</p>
                    </div>
                    <div className="text-right">
                      {voided ? <p className="mb-1 inline-flex rounded-full bg-clay-100 px-2.5 py-1 font-mono text-[11px] font-bold text-clay-700">Void</p> : null}
                      <p className={`font-semibold ${voided ? "text-ink-400 line-through" : "text-forest-800"}`}>{formatCedis(payment.amount)}</p>
                      <p className="text-xs text-ink-400">{payment.balanceAfter == null ? "—" : formatCedis(payment.balanceAfter)}</p>
                      {!voided && ledger.canWrite ? (
                        <button type="button" className="mt-2 text-sm font-semibold text-clay-700" onClick={() => { setVoiding(payment); setVoidReason(""); setVoidError(""); }}>
                          Void payment
                        </button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState title={history.length ? "No payments for this term" : "No payments yet"} body={history.length ? "Earlier terms stay on the ledger. Show them if you need the audit history." : "Recorded payments will appear here."} />}
      </Card>
      {receipt && student ? <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} /> : null}
      {voiding ? (
        <Modal title="Void payment" subtitle={`${voiding.studentName} · ${formatCedis(voiding.amount)} · ${voiding.txnId}`} onClose={() => setVoiding(null)}>
          <p className="mb-3 text-sm text-ink-700">The payment stays on the ledger for audit. It will no longer count toward the balance or the collected total.</p>
          <Field label="Reason">
            <TextInput value={voidReason} onChange={(event) => { setVoidReason(event.target.value); setVoidError(""); }} required placeholder="Why this payment is being voided" />
          </Field>
          {voidError ? <p role="alert" className="mb-3 text-sm font-semibold text-clay-700">{voidError}</p> : null}
          <Button
            type="button"
            variant="danger"
            className="w-full"
            onClick={async () => {
              if (!voidReason.trim()) {
                setVoidError("A void reason is required.");
                return;
              }
              try {
                await ledger.voidPayment(voiding.id, voidReason);
                setVoiding(null);
                setVoidReason("");
                setVoidError("");
              } catch (error) {
                setVoidError(error instanceof Error ? error.message : "The payment was not voided.");
              }
            }}
          >
            Void payment
          </Button>
        </Modal>
      ) : null}
    </div>
  );
}

function MomoLink({ studentId, balance }: { studentId: string; balance: number }) {
  const ledger = useLedger();
  const [link, setLink] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="mb-3 grid gap-2">
      <Button
        type="button"
        variant="ghost"
        disabled={pending || balance <= 0}
        onClick={async () => {
          if (ledger.mode === "demo") {
            ledger.report("Demo mode does not create a Paystack charge. No money moves.", "err");
            return;
          }
          setPending(true);
          try {
            const response = await fetch("/api/paystack/link", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ studentId }),
            });
            const body = (await response.json()) as { url?: string | null; error?: string; stub?: boolean };
            if (!response.ok || body.stub || !body.url) {
              setLink(null);
              throw new Error(body.error || "Paystack did not create a link. Nothing was charged.");
            }
            setLink(body.url);
            ledger.report("Mobile money link ready. Reminders can include it.");
          } catch (error) {
            ledger.report(error instanceof Error ? error.message : "The payment link was not created.", "err");
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? "Creating link…" : "Create MoMo payment link"}
      </Button>
      {link ? <p className="break-all rounded-xl bg-mint-50 p-3 text-sm">{link}</p> : <p className="text-sm text-ink-400">Without a Paystack test key this stays a stub and no money moves. A verified webhook records the payment once.</p>}
    </div>
  );
}

function messageFor(school: NonNullable<ReturnType<typeof useLedger>["school"]>, student: NonNullable<ReturnType<typeof useLedger>["students"][number]>, amount: number, method: string, paidOn: string, txnId: string, balanceAfter: number) {
  return fillTemplate(school.tplPayment || DEFAULT_TPL_PAYMENT, paymentTemplateVars({
    school,
    student,
    amount,
    method,
    paidOnLabel: formatDate(paidOn),
    txnId,
    balanceAfter,
  }));
}

function ReceiptModal({ receipt, onClose }: { receipt: { amount: number; txnId: string; method: string; paidOn: string; studentId: string; balanceAfter: number }; onClose: () => void }) {
  const ledger = useLedger();
  const student = ledger.students.find((item) => item.id === receipt.studentId);
  if (!ledger.school || !student) return null;
  const fresh = ledger.students.find((item) => item.id === student.id) ?? student;
  const text = messageFor(ledger.school, fresh, receipt.amount, receipt.method, receipt.paidOn, receipt.txnId, fresh.balance);
  const href = whatsAppLink(fresh.parentPhone, text);
  return (
    <Modal title="Payment recorded" subtitle="The balance comes from the payment ledger." onClose={onClose}>
      <div className="rounded-xl border border-dashed border-mint-200 p-4 text-center">
        <p className="font-mono text-xs uppercase">{ledger.school.name}</p>
        <p className="font-display text-4xl text-forest-800">{formatCedis(receipt.amount)}</p>
        <p className="mt-2 text-sm">{studentName(fresh)} · {receipt.method} · {formatDate(receipt.paidOn)}</p>
        <p className="font-mono text-xs">{receipt.txnId}</p>
        <p className="mt-2 text-sm">Balance now {formatCedis(fresh.balance)}</p>
      </div>
      <pre className="mt-3 rounded-xl bg-[#E5DDD5] p-3 text-sm whitespace-pre-wrap">{text}</pre>
      <div className="mt-4 grid gap-2">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#128C4A] font-semibold text-white"
            onClick={() => {
              void ledger.logMessage({
                channel: "whatsapp",
                messageType: "receipt",
                recipient: fresh.parentName,
                studentLabel: studentName(fresh),
                txnId: receipt.txnId,
                status: "opened",
              });
            }}
          >
            Open WhatsApp
          </a>
        ) : <p className="text-sm text-clay-700">This parent has no valid Ghana WhatsApp number, so no message was opened.</p>}
        <Button type="button" variant="ghost" onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
