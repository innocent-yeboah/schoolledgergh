export const PLATFORM_EVENT_TYPES = [
  "sign_in",
  "sign_up",
  "school_created",
  "payment_recorded",
  "payment_voided",
  "student_archived",
  "momo_import",
  "student_import",
  "staff_invited",
  "staff_joined",
  "staff_role_changed",
  "staff_removed",
  "reminder_sent",
  "settings_changed",
  "owner_viewed_school",
  "portal_link_created",
  "portal_link_revoked",
] as const;

export type PlatformEventType = (typeof PLATFORM_EVENT_TYPES)[number];

export type PlatformEventInput = {
  eventType: PlatformEventType;
  actorUserId?: string | null;
  actorEmail?: string | null;
  schoolId?: string | null;
  schoolName?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  source?: "app" | "trigger" | "backfill";
  occurredAt?: string;
  dedupeKey?: string | null;
};

export type PlatformEventRecord = {
  id: string;
  occurredAt: string;
  eventType: PlatformEventType;
  actorUserId: string | null;
  actorEmail: string;
  schoolId: string | null;
  schoolName: string;
  summary: string;
  metadata: Record<string, unknown>;
  source: string;
};

export function isPlatformEventType(value: string): value is PlatformEventType {
  return (PLATFORM_EVENT_TYPES as readonly string[]).includes(value);
}

export function clipSummary(value: string): string {
  return value.trim().slice(0, 500);
}

export function eventRow(input: PlatformEventInput) {
  const summary = clipSummary(input.summary);
  if (!summary) throw new Error("An event summary is required.");
  if (!isPlatformEventType(input.eventType)) throw new Error("Unknown event type.");
  return {
    event_type: input.eventType,
    actor_user_id: input.actorUserId || null,
    actor_email: (input.actorEmail ?? "").trim().slice(0, 320),
    school_id: input.schoolId || null,
    school_name: (input.schoolName ?? "").trim().slice(0, 160),
    summary,
    metadata: input.metadata ?? {},
    source: input.source ?? "app",
    occurred_at: input.occurredAt,
    dedupe_key: input.dedupeKey || null,
  };
}
