import { NextResponse } from "next/server";
import { requireAdminService } from "@/lib/admin/gate";
import { loadConsoleDataset } from "@/lib/admin/load";
import { recordAppError } from "@/lib/events/errors";

export async function GET() {
  const gate = await requireAdminService();
  if (gate instanceof NextResponse) return gate;
  try {
    const dataset = await loadConsoleDataset(gate.service);
    return NextResponse.json({ schools: dataset.schools });
  } catch (error) {
    await recordAppError({ source: "admin-schools", path: "/api/admin/console/schools", message: error });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Schools could not be loaded." }, { status: 500 });
  }
}
