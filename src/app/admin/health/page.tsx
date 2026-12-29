"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import { useAdmin } from "@/context/admin";
import type { HealthSnapshot } from "@/lib/admin/health";
import { formatWhen } from "@/lib/format";

type ErrorRow = { id: string; occurredAt: string; source: string; path: string; message: string; digest: string };

const DEMO_HEALTH: HealthSnapshot = {
  flags: [
    { id: "paystack", label: "Paystack keys present", ok: false },
    { id: "sms_live", label: "SMS live", ok: false },
    { id: "sms_keys", label: "SMS provider keys present", ok: false },
    { id: "supabase_secret", label: "Supabase secret key present", ok: false },
  ],
};

export default function AdminHealthPage() {
  const admin = useAdmin();
  const [liveHealth, setLiveHealth] = useState<HealthSnapshot | null>(null);
  const [errors, setErrors] = useState<ErrorRow[]>([]);
  const health = admin.mode === "demo" ? DEMO_HEALTH : liveHealth;

  useEffect(() => {
    if (admin.mode !== "live") return;
    let cancelled = false;
    fetch("/api/admin/health")
      .then(async (response) => {
        const body = (await response.json()) as { health?: HealthSnapshot; errors?: ErrorRow[] };
        if (response.ok && !cancelled) {
          setLiveHealth(body.health ?? null);
          setErrors(body.errors ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setLiveHealth(null);
      });
    return () => {
      cancelled = true;
    };
  }, [admin.mode]);

  return (
    <div className="grid gap-4">
      <Card title="Integrations">
        <p className="mb-3 text-sm text-ink-400">Yes or no only. Secret values are never shown.</p>
        <ul className="divide-y divide-mint-100">
          {(health?.flags ?? []).map((flag) => (
            <li key={flag.id} className="flex items-center justify-between py-3">
              <span>{flag.label}</span>
              <span className={`font-semibold ${flag.ok ? "text-forest-800" : "text-clay-700"}`}>{flag.ok ? "Yes" : "No"}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Recent server errors">
        {errors.length ? (
          <ul className="divide-y divide-mint-100">
            {errors.map((item) => (
              <li key={item.id} className="py-3">
                <p className="font-semibold">{item.message}</p>
                <p className="text-sm text-ink-400">{item.source} · {item.path || "server"} · {formatWhen(item.occurredAt)}</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-400">No recent server errors were recorded.</p>}
      </Card>
    </div>
  );
}
