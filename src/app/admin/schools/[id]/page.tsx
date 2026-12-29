"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, Stat } from "@/components/ui";
import { useAdmin } from "@/context/admin";
import { demoConsoleEvents, demoConsoleSchools } from "@/lib/admin/demo-console";
import type { SchoolConsoleRow } from "@/lib/admin/metrics";
import type { PlatformEventRecord } from "@/lib/events/types";
import { formatCedis, formatWhen } from "@/lib/format";
import { payoutStatusLabel } from "@/lib/paystack/payout";

type Detail = {
  school: SchoolConsoleRow;
  users: Array<{ id: string; name: string; phone: string; email: string; role: string; createdAt: string }>;
  recent: PlatformEventRecord[];
};

export default function AdminSchoolDetailPage() {
  const admin = useAdmin();
  const params = useParams<{ id: string }>();
  const [liveDetail, setLiveDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const demoDetail = (() => {
    if (admin.mode !== "demo") return null;
    const school = demoConsoleSchools().find((row) => row.id === params.id);
    if (!school) return null;
    return {
      school,
      users: [{ id: school.userId, name: school.adminName, phone: school.phone, email: school.email, role: "School admin", createdAt: school.createdAt }],
      recent: demoConsoleEvents().filter((event) => event.schoolId === school.id),
    };
  })();
  const detail = admin.mode === "demo" ? demoDetail : liveDetail;

  useEffect(() => {
    if (admin.mode !== "live") return;
    let cancelled = false;
    fetch(`/api/admin/schools/${params.id}`)
      .then(async (response) => {
        const body = (await response.json()) as Detail & { error?: string };
        if (!response.ok) throw new Error(body.error || "The school could not be loaded.");
        if (!cancelled) setLiveDetail(body);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "The school could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [admin.mode, params.id]);

  if (admin.mode === "demo" && !detail) return <p className="rounded-2xl bg-clay-100 px-4 py-3 text-sm text-clay-700">School not found.</p>;
  if (error) return <p className="rounded-2xl bg-clay-100 px-4 py-3 text-sm text-clay-700">{error}</p>;
  if (!detail) return <p className="text-sm text-ink-400">Loading school detail.</p>;
  const { school } = detail;

  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-400"><Link href="/admin/schools" className="font-semibold text-forest-800">Schools</Link> · Read-only</p>
      <div>
        <h1 className="font-display text-2xl font-semibold">{school.name}</h1>
        <p className="capitalize text-sm text-ink-400">{school.plan} · {school.status} · {school.term} {school.academicYear}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Students" value={String(school.studentCount)} />
        <Stat label="Collected" value={formatCedis(school.feesCollected)} detail={`Due ${formatCedis(school.feesDue)}`} tone="gold" />
        <Stat label="Collection rate" value={`${school.collectionRate}%`} tone="blue" />
        <Stat label="Last activity" value={school.lastActivityAt ? formatWhen(school.lastActivityAt) : "—"} />
      </div>
      <Card title="School">
        <dl className="grid gap-2 text-sm">
          <p><strong>Admin:</strong> {school.adminName || "—"}</p>
          <p><strong>Email:</strong> {school.email || "—"}</p>
          <p><strong>Phone:</strong> {school.phone || "—"}</p>
          <p><strong>Address:</strong> {school.address || "—"}</p>
          <p><strong>Staff users:</strong> {school.staffCount}</p>
          <p><strong>MoMo imports:</strong> {school.momoImports}</p>
          <p><strong>Reminders sent:</strong> {school.remindersSent}</p>
          <p><strong>Payout:</strong> {payoutStatusLabel(school.payoutStatus)}</p>
        </dl>
      </Card>
      <Card title="Users">
        <ul className="divide-y divide-mint-100">
          {detail.users.map((user) => (
            <li key={user.id} className="py-3">
              <p className="font-semibold">{user.name}</p>
              <p className="text-sm text-ink-400">{user.role} · {user.email || "No email"} · {user.phone || "No phone"}</p>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Recent activity">
        {detail.recent.length ? (
          <ul className="divide-y divide-mint-100">
            {detail.recent.map((event) => (
              <li key={event.id} className="py-3">
                <p className="font-semibold">{event.summary}</p>
                <p className="text-sm text-ink-400">{formatWhen(event.occurredAt)}</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-400">No recent events for this school.</p>}
      </Card>
    </div>
  );
}
