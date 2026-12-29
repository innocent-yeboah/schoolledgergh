"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, EmptyState, Field, TextInput } from "@/components/ui";
import { useAdmin } from "@/context/admin";
import { suggestedAcademicPeriod } from "@/lib/academic";
import { demoConsoleSchools } from "@/lib/admin/demo-console";
import { sortSchools, type SchoolConsoleRow } from "@/lib/admin/metrics";
import { downloadCsv } from "@/lib/csv";
import { formatCedis, formatWhen, todayISO } from "@/lib/format";
import { payoutStatusLabel } from "@/lib/paystack/payout";

type SortKey = "name" | "status" | "studentCount" | "feesCollected" | "collectionRate" | "lastActivityAt";

export default function AdminSchoolsPage() {
  const admin = useAdmin();
  const suggested = suggestedAcademicPeriod(new Date());
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [liveRows, setLiveRows] = useState<SchoolConsoleRow[]>([]);
  const rows = admin.mode === "demo" ? demoConsoleSchools() : liveRows;
  const [form, setForm] = useState({
    name: "",
    adminName: "",
    phone: "",
    email: "",
    password: "",
    address: "",
    term: suggested.term,
    academicYear: suggested.academicYear,
  });

  useEffect(() => {
    if (admin.mode !== "live") return;
    let cancelled = false;
    fetch("/api/admin/console/schools")
      .then(async (response) => {
        const body = (await response.json()) as { schools?: SchoolConsoleRow[] };
        if (response.ok && !cancelled) setLiveRows(body.schools ?? []);
      })
      .catch(() => {
        if (!cancelled) setLiveRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [admin.mode, admin.schools]);

  const visible = useMemo(() => {
    const filtered = rows.filter((school) => school.name.toLowerCase().includes(query.trim().toLowerCase()));
    return sortSchools(filtered, sortKey, direction);
  }, [rows, query, sortKey, direction]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setDirection((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setDirection(key === "name" || key === "status" ? "asc" : "desc");
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <TextInput className="max-w-sm" placeholder="Search school name" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search schools" />
        <Button type="button" variant="ghost" onClick={() => downloadCsv(`schools-${todayISO()}.csv`, [["Name", "Plan", "Status", "Payout", "Students", "Due", "Collected", "Rate", "Staff", "MoMo imports", "Reminders"], ...visible.map((school) => [school.name, school.plan, school.status, payoutStatusLabel(school.payoutStatus), school.studentCount, school.feesDue, school.feesCollected, school.collectionRate, school.staffCount, school.momoImports, school.remindersSent])])}>Export CSV</Button>
      </div>
      <div className="hidden overflow-x-auto rounded-2xl border border-mint-200 bg-white md:block">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-mint-50 text-xs uppercase tracking-wide text-ink-400">
            <tr>
              {[
                ["name", "School"],
                ["status", "Plan / status"],
                ["studentCount", "Students"],
                ["feesCollected", "Due / collected"],
                ["collectionRate", "Rate"],
                ["lastActivityAt", "Last activity"],
              ].map(([key, label]) => (
                <th key={key} className="px-3 py-3">
                  <button type="button" className="font-semibold" onClick={() => toggleSort(key as SortKey)}>{label}</button>
                </th>
              ))}
              <th className="px-3 py-3">Payout</th>
              <th className="px-3 py-3">Staff</th>
              <th className="px-3 py-3">MoMo</th>
              <th className="px-3 py-3">Reminders</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((school) => (
              <tr key={school.id} className="border-t border-mint-100">
                <td className="px-3 py-3"><Link href={`/admin/schools/${school.id}`} className="font-semibold text-forest-800">{school.name}</Link></td>
                <td className="px-3 py-3 capitalize">{school.plan} · {school.status}</td>
                <td className="px-3 py-3">{school.studentCount}</td>
                <td className="px-3 py-3">{formatCedis(school.feesDue)} / {formatCedis(school.feesCollected)}</td>
                <td className="px-3 py-3">{school.collectionRate}%</td>
                <td className="px-3 py-3">{school.lastActivityAt ? formatWhen(school.lastActivityAt) : "—"}</td>
                <td className="px-3 py-3">{payoutStatusLabel(school.payoutStatus)}</td>
                <td className="px-3 py-3">{school.staffCount}</td>
                <td className="px-3 py-3">{school.momoImports}</td>
                <td className="px-3 py-3">{school.remindersSent}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-3 md:hidden">
        {visible.length ? visible.map((school) => (
          <article key={school.id} className="rounded-2xl border border-mint-200 bg-white p-4">
            <Link href={`/admin/schools/${school.id}`} className="text-lg font-semibold text-forest-800">{school.name}</Link>
            <p className="text-sm capitalize text-ink-400">{school.plan} · {school.status} · {school.term}</p>
            <p className="mt-1 text-sm">{school.studentCount} students · {formatCedis(school.feesCollected)} of {formatCedis(school.feesDue)} · {school.collectionRate}%</p>
            <p className="text-sm text-ink-400">Payout {payoutStatusLabel(school.payoutStatus)} · {school.staffCount} staff · {school.momoImports} MoMo imports · {school.remindersSent} reminders</p>
            <p className="text-sm text-ink-400">Last activity {school.lastActivityAt ? formatWhen(school.lastActivityAt) : "—"}</p>
          </article>
        )) : <EmptyState title="No schools" body="Add a school to give it a login." />}
      </div>
      <Card title="Add school">
        <form
          className="grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            await admin.createSchool(form);
            setForm({ ...form, name: "", adminName: "", phone: "", email: "", password: "", address: "" });
          }}
        >
          <Field label="School name"><TextInput value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></Field>
          <Field label="Admin name"><TextInput value={form.adminName} onChange={(event) => setForm({ ...form, adminName: event.target.value })} /></Field>
          <Field label="Phone"><TextInput value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
          <Field label="Email"><TextInput type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></Field>
          <Field label="Temporary password"><TextInput type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required /></Field>
          <Field label="Term">
            <select className="min-h-12 w-full rounded-xl border border-mint-200 px-3" value={form.term} onChange={(event) => setForm({ ...form, term: event.target.value })}>
              <option>Term 1</option>
              <option>Term 2</option>
              <option>Term 3</option>
            </select>
          </Field>
          <Field label="Academic year"><TextInput value={form.academicYear} onChange={(event) => setForm({ ...form, academicYear: event.target.value })} required /></Field>
          <Field label="Address"><TextInput value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></Field>
          <Button type="submit">Create school account</Button>
        </form>
      </Card>
    </div>
  );
}
