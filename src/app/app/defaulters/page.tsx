"use client";

import { useMemo, useState } from "react";
import { Button, Card, EmptyState, Field, SelectInput, TextInput } from "@/components/ui";
import { useLedger } from "@/context/ledger";
import { downloadCsv } from "@/lib/csv";
import { bulkReminderText, defaultersCsv, defaultersTotal, listDefaulters, type DefaulterSort } from "@/lib/defaulters";
import { CLASSES, DEFAULT_TPL_REMINDER, fillTemplate, reminderVars } from "@/lib/domain";
import { formatCedis, formatDate, todayISO } from "@/lib/format";
import { whatsAppLink } from "@/lib/phone";

export default function DefaultersPage() {
  const ledger = useLedger();
  const [className, setClassName] = useState("");
  const [minBalance, setMinBalance] = useState("");
  const [sort, setSort] = useState<DefaulterSort>("balance-desc");
  const [copied, setCopied] = useState(false);
  const rows = useMemo(
    () =>
      listDefaulters(ledger.students, {
        className,
        minBalance: minBalance.trim() ? Number(minBalance) : 0,
        sort,
      }),
    [className, ledger.students, minBalance, sort],
  );
  const total = defaultersTotal(rows);
  const reminder = ledger.school ? bulkReminderText(ledger.school.name, ledger.school.term, ledger.school.academicYear, rows) : "";

  return (
    <div className="grid gap-4">
      <Card title="Still owing this term">
        <p className="font-display text-3xl font-semibold text-clay-700">{formatCedis(total)}</p>
        <p className="mt-1 text-sm text-ink-400">{rows.length} student{rows.length === 1 ? "" : "s"} with a balance. Archived students and voided payments are left out.</p>
      </Card>
      <Card title="Filters">
        <Field label="Class">
          <SelectInput value={className} onChange={(event) => setClassName(event.target.value)}>
            <option value="">All classes</option>
            {CLASSES.map((name) => <option key={name}>{name}</option>)}
          </SelectInput>
        </Field>
        <Field label="Minimum balance (GH₵)">
          <TextInput inputMode="decimal" value={minBalance} onChange={(event) => setMinBalance(event.target.value)} placeholder="0" />
        </Field>
        <Field label="Sort">
          <SelectInput value={sort} onChange={(event) => setSort(event.target.value as DefaulterSort)}>
            <option value="balance-desc">Balance: highest first</option>
            <option value="balance-asc">Balance: lowest first</option>
            <option value="name">Name</option>
          </SelectInput>
        </Field>
        <div className="grid gap-2">
          <Button type="button" variant="ghost" onClick={() => downloadCsv(`defaulters-${todayISO()}.csv`, defaultersCsv(rows))}>
            Export CSV
          </Button>
          <Button
            type="button"
            variant="whatsapp"
            disabled={!rows.length}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(reminder);
                setCopied(true);
                ledger.report("Reminder list copied. Paste it into WhatsApp or SMS.");
              } catch {
                ledger.report("The reminder list could not be copied.", "err");
              }
            }}
          >
            {copied ? "Copied reminder list" : "Copy reminders"}
          </Button>
        </div>
      </Card>
      <div className="overflow-hidden rounded-2xl border border-mint-200 bg-white">
        {rows.length ? rows.map((row) => {
          const student = ledger.students.find((item) => item.id === row.id);
          const text = ledger.school && student ? fillTemplate(ledger.school.tplReminder || DEFAULT_TPL_REMINDER, reminderVars(ledger.school, student)) : "";
          const href = whatsAppLink(row.parentPhone, text);
          return (
            <article key={row.id} className="border-b border-mint-100 p-4 last:border-b-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold">{row.name}</p>
                  <p className="font-mono text-xs text-ink-400">{row.id} · {row.className}</p>
                </div>
                <p className="font-semibold text-clay-700">{formatCedis(row.balance)}</p>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div><dt className="text-ink-400">Fee due</dt><dd className="font-semibold">{formatCedis(row.termFee)}</dd></div>
                <div><dt className="text-ink-400">Paid</dt><dd className="font-semibold">{formatCedis(row.paid)}</dd></div>
                <div><dt className="text-ink-400">Last payment</dt><dd className="font-semibold">{formatDate(row.lastPaymentOn)}</dd></div>
                <div><dt className="text-ink-400">Parent phone</dt><dd className="font-semibold">{row.parentPhone || "—"}</dd></div>
              </dl>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#128C4A] font-semibold text-white"
                  onClick={() => {
                    void ledger.logMessage({
                      channel: "whatsapp",
                      messageType: "reminder",
                      recipient: row.parentName,
                      studentLabel: row.name,
                      txnId: "",
                      status: "opened",
                    });
                  }}
                >
                  WhatsApp reminder
                </a>
              ) : <p className="mt-3 text-sm text-ink-400">No valid WhatsApp number</p>}
            </article>
          );
        }) : <EmptyState title="No matching balances" body="Every student on this filter has paid, or the roll is empty." />}
      </div>
    </div>
  );
}
