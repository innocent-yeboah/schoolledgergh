type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export const PORTAL_LOOKUP_LIMIT = 30;
export const PORTAL_LOOKUP_WINDOW_MS = 10 * 60 * 1000;
export const PORTAL_PAY_LIMIT = 12;
export const PORTAL_PAY_WINDOW_MS = 10 * 60 * 1000;

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function takeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): { ok: true } | { ok: false; retryAfterSec: number } {
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (current.count >= limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { ok: true };
}

export function resetRateLimitForTests(): void {
  buckets.clear();
}
