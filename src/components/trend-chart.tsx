"use client";

import type { DailyPoint } from "@/lib/admin/metrics";
import { formatCedis } from "@/lib/format";

export function TrendChart({ points }: { points: DailyPoint[] }) {
  const maxCollections = Math.max(1, ...points.map((point) => point.collections));
  const maxActivity = Math.max(1, ...points.map((point) => point.activity));
  return (
    <div>
      <div className="flex h-40 items-end gap-0.5" role="img" aria-label="Daily collections and activity over the last 30 days">
        {points.map((point) => (
          <div key={point.date} className="flex h-full min-w-0 flex-1 flex-col items-stretch justify-end gap-0.5" title={`${point.date}: ${formatCedis(point.collections)}, ${point.activity} events`}>
            <div className="w-full rounded-t bg-forest-800" style={{ height: `${Math.max(point.collections > 0 ? 8 : 2, (point.collections / maxCollections) * 72)}%` }} />
            <div className="w-full rounded-t bg-gold-600" style={{ height: `${Math.max(point.activity > 0 ? 6 : 2, (point.activity / maxActivity) * 24)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-ink-400">
        <span>{points[0]?.date ?? ""}</span>
        <span>Last 30 days</span>
        <span>{points[points.length - 1]?.date ?? ""}</span>
      </div>
      <p className="mt-2 text-xs text-ink-400">Green bars are collections in GHS. Gold bars are activity events.</p>
    </div>
  );
}
