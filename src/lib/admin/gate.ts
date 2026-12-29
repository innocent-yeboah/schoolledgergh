import "server-only";
import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/require-admin";
import { createServiceClient } from "@/lib/supabase/admin";
import type { PlatformAccess } from "@/lib/auth/platform-admin";

export async function requireAdminService(): Promise<
  | { access: PlatformAccess; service: NonNullable<ReturnType<typeof createServiceClient>> }
  | NextResponse
> {
  const access = await requirePlatformAdmin();
  if (access instanceof NextResponse) return access;
  const service = createServiceClient();
  if (!service) {
    return NextResponse.json(
      { error: "Platform admin cannot use the public anon key. Set SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY on the server." },
      { status: 503 },
    );
  }
  return { access, service };
}
