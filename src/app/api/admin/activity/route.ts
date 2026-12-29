import { NextResponse } from "next/server";
import { requireAdminService } from "@/lib/admin/gate";
import { mapEvent } from "@/lib/admin/load";
import { isPlatformEventType } from "@/lib/events/types";
import { recordAppError } from "@/lib/events/errors";

export async function GET(request: Request) {
  const gate = await requireAdminService();
  if (gate instanceof NextResponse) return gate;
  try {
    const url = new URL(request.url);
    const type = url.searchParams.get("type") ?? "";
    const schoolId = url.searchParams.get("schoolId") ?? "";
    const query = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
    let builder = gate.service
      .from("platform_events")
      .select("id, occurred_at, event_type, actor_user_id, actor_email, school_id, school_name, summary, metadata, source")
      .order("occurred_at", { ascending: false })
      .limit(200);
    if (type && isPlatformEventType(type)) builder = builder.eq("event_type", type);
    if (schoolId) builder = builder.eq("school_id", schoolId);
    const result = await builder;
    if (result.error) throw new Error(result.error.message);
    const events = ((result.data ?? []) as Parameters<typeof mapEvent>[0][])
      .map(mapEvent)
      .filter((row): row is NonNullable<typeof row> => Boolean(row))
      .filter((row) => {
        if (!query) return true;
        return `${row.summary} ${row.schoolName} ${row.actorEmail} ${row.eventType}`.toLowerCase().includes(query);
      });
    return NextResponse.json({ events });
  } catch (error) {
    await recordAppError({ source: "admin-activity", path: "/api/admin/activity", message: error });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Activity could not be loaded." }, { status: 500 });
  }
}
