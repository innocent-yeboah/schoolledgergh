import { NextResponse } from "next/server";
import { requireAdminService } from "@/lib/admin/gate";
import { healthContainsSecret, integrationHealth } from "@/lib/admin/health";
import { loadRecentErrors } from "@/lib/admin/load";
import { recordAppError } from "@/lib/events/errors";

export async function GET() {
  const gate = await requireAdminService();
  if (gate instanceof NextResponse) return gate;
  try {
    const health = integrationHealth();
    const errors = await loadRecentErrors(gate.service);
    const payload = { health, errors };
    if (healthContainsSecret(payload)) {
      return NextResponse.json({ error: "Health data could not be shown safely." }, { status: 500 });
    }
    return NextResponse.json(payload);
  } catch (error) {
    await recordAppError({ source: "admin-health", path: "/api/admin/health", message: error });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Health could not be loaded." }, { status: 500 });
  }
}
