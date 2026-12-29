import { NextResponse } from "next/server";
import { requireAdminService } from "@/lib/admin/gate";
import { loadSchoolDetail } from "@/lib/admin/load";
import { requirePlatformAdmin } from "@/lib/auth/require-admin";
import { logPlatformEvent } from "@/lib/events/log";
import { recordAppError } from "@/lib/events/errors";
import { createServiceClient } from "@/lib/supabase/admin";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminService();
  if (gate instanceof NextResponse) return gate;
  const { id } = await context.params;
  try {
    const detail = await loadSchoolDetail(gate.service, id);
    if (!detail) return NextResponse.json({ error: "School not found." }, { status: 404 });
    await logPlatformEvent({
      eventType: "owner_viewed_school",
      actorUserId: gate.access.userId,
      actorEmail: gate.access.email,
      schoolId: detail.school.id,
      schoolName: detail.school.name,
      summary: `${gate.access.email || "The owner"} opened ${detail.school.name}.`,
      metadata: { school_id: detail.school.id },
      source: "app",
    });
    return NextResponse.json(detail);
  } catch (error) {
    await recordAppError({ source: "admin-school-detail", path: `/api/admin/schools/${id}`, message: error });
    return NextResponse.json({ error: error instanceof Error ? error.message : "The school could not be loaded." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requirePlatformAdmin();
  if (access instanceof NextResponse) return access;
  const service = createServiceClient();
  if (!service) {
    return NextResponse.json({ error: "The server secret key is not configured, so the school was not deleted." }, { status: 503 });
  }
  const { id } = await context.params;
  const school = await service.from("schools").select("user_id, name").eq("id", id).maybeSingle();
  if (school.error) return NextResponse.json({ error: school.error.message }, { status: 500 });
  if (!school.data) return NextResponse.json({ error: "School not found." }, { status: 404 });
  const removed = await service.auth.admin.deleteUser(school.data.user_id);
  if (removed.error) return NextResponse.json({ error: removed.error.message }, { status: 500 });
  return NextResponse.json({ ok: true, name: school.data.name });
}
