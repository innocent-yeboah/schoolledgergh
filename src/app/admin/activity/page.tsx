"use client";

import { useEffect, useMemo, useState } from "react";
import { EmptyState, SelectInput, TextInput } from "@/components/ui";
import { useAdmin } from "@/context/admin";
import { demoConsoleEvents } from "@/lib/admin/demo-console";
import { PLATFORM_EVENT_TYPES, type PlatformEventRecord } from "@/lib/events/types";
import { formatWhen } from "@/lib/format";

export default function AdminActivityPage() {
  const admin = useAdmin();
  const [liveEvents, setLiveEvents] = useState<PlatformEventRecord[]>([]);
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const events = admin.mode === "demo" ? demoConsoleEvents() : liveEvents;

  useEffect(() => {
    if (admin.mode !== "live") return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (type) params.set("type", type);
    if (query.trim()) params.set("q", query.trim());
    fetch(`/api/admin/activity?${params.toString()}`)
      .then(async (response) => {
        const body = (await response.json()) as { events?: PlatformEventRecord[] };
        if (response.ok && !cancelled) setLiveEvents(body.events ?? []);
      })
      .catch(() => {
        if (!cancelled) setLiveEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [admin.mode, type, query]);

  const visible = useMemo(() => {
    if (admin.mode !== "demo") return events;
    return events.filter((event) => (!type || event.eventType === type) && `${event.summary} ${event.schoolName}`.toLowerCase().includes(query.trim().toLowerCase()));
  }, [admin.mode, events, type, query]);

  return (
    <div className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-2">
        <TextInput placeholder="Search activity" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search activity" />
        <SelectInput value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by event type">
          <option value="">All events</option>
          {PLATFORM_EVENT_TYPES.map((item) => (
            <option key={item} value={item}>{item.replaceAll("_", " ")}</option>
          ))}
        </SelectInput>
      </div>
      {visible.length ? (
        <ul className="divide-y divide-mint-100 rounded-2xl border border-mint-200 bg-white">
          {visible.map((event) => (
            <li key={event.id} className="px-4 py-3">
              <p className="font-semibold">{event.summary}</p>
              <p className="text-sm capitalize text-ink-400">{event.eventType.replaceAll("_", " ")} · {event.schoolName || "Platform"} · {event.actorEmail || event.actorUserId || "Staff"} · {formatWhen(event.occurredAt)}</p>
            </li>
          ))}
        </ul>
      ) : <EmptyState title="No events" body="Sign-ins, payments, voids, imports, and reminders will show here." />}
    </div>
  );
}
