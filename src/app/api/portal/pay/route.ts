import { clientIp, PORTAL_PAY_LIMIT, PORTAL_PAY_WINDOW_MS, takeRateLimit } from "@/lib/portal/rate-limit";
import { invalidPortalResponse, portalJson } from "@/lib/portal/http";
import { startPortalPayment } from "@/lib/portal/pay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const limited = takeRateLimit(`portal-pay:${clientIp(request)}`, PORTAL_PAY_LIMIT, PORTAL_PAY_WINDOW_MS);
  if (!limited.ok) {
    return portalJson({ error: "Please wait a moment and try again." }, 429);
  }

  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  try {
    const result = await startPortalPayment({
      token,
      amount: body?.amount,
      origin: new URL(request.url).origin,
    });
    return portalJson(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "This link is not valid.";
    if (message === "This link is not valid.") return invalidPortalResponse();
    return portalJson({ error: message }, 400);
  }
}
