"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TrendChart } from "@/components/trend-chart";
import { Card, Stat } from "@/components/ui";
import { useAdmin } from "@/context/admin";
import { demoOverview } from "@/lib/admin/demo-console";
import type { OverviewMetrics } from "@/lib/admin/metrics";
import { formatCedis } from "@/lib/format";

export default function AdminOverviewPage() {
  const admin = useAdmin();
  const [liveOverview, setLiveOverview] = useState<OverviewMetrics | null>(null);
  const [error, setError] = useState("");
  const overview = admin.mode === "demo" ? demoOverview() : liveOverview;

  useEffect(() => {
    if (admin.mode !== "live") return;
    let cancelled = false;
    fetch("/api/admin/overview")
      .then(async (response) => {
        const body = (await response.json()) as { overview?: OverviewMetrics; error?: string };
        if (!response.ok || !body.overview) throw new Error(body.error || "Overview could not be loaded.");
        if (!cancelled) setLiveOverview(body.overview);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Overview could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [admin.mode]);

  if (error) return <p className="rounded-2xl bg-clay-100 px-4 py-3 text-sm text-clay-700">{error}</p>;
  if (!overview) return <p className="text-sm text-ink-400">Loading the owner overview.</p>;

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Schools" value={String(overview.schools.total)} detail={`${overview.schools.active} active · ${overview.schools.pilot} pilot · ${overview.schools.inactive} inactive`} />
        <Stat label="Students" value={String(overview.students)} detail="Active enrolment" tone="blue" />
        <Stat label="Collections" value={formatCedis(overview.collectionsThisTerm)} detail="This term, voids excluded" tone="gold" />
        <Stat label="Payments today" value={String(overview.paymentsToday)} detail={`${overview.paymentsThisWeek} this week`} />
        <Stat label="New sign-ups" value={String(overview.newSignups)} detail="Last 7 days" tone="blue" />
      </div>
      <Card title="Daily collections and activity">
        <TrendChart points={overview.trend} />
      </Card>
      <Card title="Follow up">
        {overview.alerts.length ? (
          <ul className="divide-y divide-mint-100">
            {overview.alerts.map((alert) => (
              <li key={`${alert.schoolId}-${alert.kind}`} className="py-3">
                <Link href={`/admin/schools/${alert.schoolId}`} className="font-semibold text-forest-800">{alert.schoolName}</Link>
                <p className="text-sm text-ink-400">{alert.detail}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-400">No quiet schools or unusual void counts right now.</p>
        )}
      </Card>
      <div className="grid gap-2 sm:grid-cols-2">
        <Link href="/admin/schools" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-forest-800 font-semibold text-white">All schools</Link>
        <Link href="/admin/activity" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-mint-200 bg-white font-semibold">Activity feed</Link>
        <Link href="/admin/health" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-mint-200 bg-white font-semibold">Health</Link>
        <Link href="/admin/broadcast" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-mint-200 bg-white font-semibold">Broadcast</Link>
      </div>
    </div>
  );
}
