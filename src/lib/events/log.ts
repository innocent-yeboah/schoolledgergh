import "server-only";
import { eventRow, type PlatformEventInput } from "@/lib/events/types";
import { createServiceClient } from "@/lib/supabase/service";

type InsertClient = {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  };
};

export async function logPlatformEvent(
  input: PlatformEventInput,
  client: InsertClient | null = createServiceClient(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!client) return { ok: false, error: "The server secret key is not configured." };
  try {
    const row = eventRow(input);
    const payload: Record<string, unknown> = { ...row };
    if (!payload.occurred_at) delete payload.occurred_at;
    if (!payload.dedupe_key) delete payload.dedupe_key;
    const { error } = await client.from("platform_events").insert(payload);
    if (error) {
      if (error.code === "23505" || /duplicate|unique/i.test(error.message)) return { ok: true };
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The event was not recorded." };
  }
}
