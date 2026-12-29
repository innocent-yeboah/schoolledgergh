import "server-only";

import { paystackMode, readPaystackEnv } from "@/lib/paystack/adapter";
import { verifiedSubaccountForSchool } from "@/lib/paystack/load-payout";
import { fixturePortalSnapshot, fixturePortalPaystackEnabled, portalFixtureEnabled } from "@/lib/portal/fixture";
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
    return { ...fixture, paystackEnabled: fixturePortalPaystackEnabled(presented) };
  }

  if (!isPortalToken(presented)) return null;

  const service = createServiceClient();
  if (!service) return null;

  const result = await service.rpc("parent_portal_snapshot", { p_token_hash: tokenHash });
  if (result.error || result.data == null) return null;
  const snapshot = parsePortalSnapshot(result.data);
  if (!snapshot) return null;
  const paystackEnabled = await portalPaystackEnabled(tokenHash);
  return { ...snapshot, paystackEnabled };
}

export function paystackReady(): boolean {
  const mode = paystackMode(readPaystackEnv());
  return mode === "test" || mode === "live";
}

async function portalPaystackEnabled(tokenHash: string): Promise<boolean> {
  if (!paystackReady()) return false;
  const service = createServiceClient();
  if (!service) return false;
  const link = await service
    .from("parent_portal_links")
    .select("school_id, revoked_at, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (link.error || !link.data || link.data.revoked_at) return false;
  if (link.data.expires_at && new Date(link.data.expires_at).getTime() <= Date.now()) return false;
  const subaccount = await verifiedSubaccountForSchool(service, link.data.school_id as string);
  return Boolean(subaccount);
}
