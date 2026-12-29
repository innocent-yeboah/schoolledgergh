import "server-only";

import { paystackMode, readPaystackEnv } from "@/lib/paystack/adapter";
import { fixturePortalSnapshot, portalFixtureEnabled } from "@/lib/portal/fixture";
import { parsePortalSnapshot } from "@/lib/portal/snapshot";
import { dummyPortalHash, hashPortalToken, isPortalToken } from "@/lib/portal/token";
import type { PortalView } from "@/lib/portal/types";
import { createServiceClient } from "@/lib/supabase/service";

export async function loadPortalView(token: string): Promise<PortalView | null> {
  const presented = token.trim();
  const tokenHash = isPortalToken(presented) ? hashPortalToken(presented) : dummyPortalHash();

  if (portalFixtureEnabled()) {
    const fixture = fixturePortalSnapshot(presented);
    if (!fixture) return null;
    return { ...fixture, paystackEnabled: paystackReady() };
  }

  if (!isPortalToken(presented)) return null;

  const service = createServiceClient();
  if (!service) return null;

  const result = await service.rpc("parent_portal_snapshot", { p_token_hash: tokenHash });
  if (result.error || result.data == null) return null;
  const snapshot = parsePortalSnapshot(result.data);
  if (!snapshot) return null;
  return { ...snapshot, paystackEnabled: paystackReady() };
}

export function paystackReady(): boolean {
  const mode = paystackMode(readPaystackEnv());
  return mode === "test" || mode === "live";
}
