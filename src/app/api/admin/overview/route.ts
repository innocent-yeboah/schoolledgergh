import { NextResponse } from "next/server";
import { requireAdminService } from "@/lib/admin/gate";
import { loadConsoleDataset, overviewFromDataset } from "@/lib/admin/load";
import { recordAppError } from "@/lib/events/errors";

export async function GET() {
  const gate = await requireAdminService();
  if (gate instanceof NextResponse) return gate;
  try {
    const dataset = await loadConsoleDataset(gate.service);
    return NextResponse.json({
      overview: overviewFromDataset(dataset),
      schools: dataset.schools,
    });
  } catch (error) {
    await recordAppError({ source: "admin-overview", path: "/api/admin/overview", message: error });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Overview could not be loaded." }, { status: 500 });
  }
}
