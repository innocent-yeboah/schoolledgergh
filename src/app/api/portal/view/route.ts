import { clientIp, PORTAL_LOOKUP_LIMIT, PORTAL_LOOKUP_WINDOW_MS, takeRateLimit } from "@/lib/portal/rate-limit";
import { invalidPortalResponse, portalJson } from "@/lib/portal/http";
import { loadPortalView } from "@/lib/portal/lookup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const limited = takeRateLimit(`portal-view:${clientIp(request)}`, PORTAL_LOOKUP_LIMIT, PORTAL_LOOKUP_WINDOW_MS);
  if (!limited.ok) {
    return portalJson({ error: "Please wait a moment and try again." }, 429);
  }

  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const view = await loadPortalView(token);
  if (!view) return invalidPortalResponse();
  return portalJson({ view });
}
