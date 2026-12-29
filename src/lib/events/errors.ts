import "server-only";
import { createServiceClient } from "@/lib/supabase/service";

const SECRETISH = /(sk_live_|sk_test_|sb_secret_|service_role|password|api[_-]?key)/i;

export function safeErrorMessage(value: unknown): string {
  const raw = value instanceof Error ? value.message : String(value ?? "Server error");
  const clipped = raw.replace(/\s+/g, " ").trim().slice(0, 500) || "Server error";
  if (SECRETISH.test(clipped)) return "A server error was recorded. Details were withheld.";
  return clipped;
}

export async function recordAppError(input: {
  source?: string;
  path?: string;
  message: unknown;
  digest?: string;
}): Promise<void> {
  const service = createServiceClient();
  if (!service) return;
  try {
    await service.from("app_errors").insert({
      source: (input.source ?? "server").slice(0, 40),
      path: (input.path ?? "").slice(0, 240),
      message: safeErrorMessage(input.message),
      digest: (input.digest ?? "").slice(0, 80),
    });
  } catch {
    // Error capture must never break the request that failed.
  }
}
