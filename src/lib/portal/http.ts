import { NextResponse } from "next/server";

export const PORTAL_NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
} as const;

export function portalJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: PORTAL_NO_STORE });
}

export function invalidPortalResponse(): NextResponse {
  return portalJson({ error: "This link is not valid." }, 404);
}
