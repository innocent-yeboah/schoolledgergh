import { NextResponse } from "next/server";
import { logPlatformEvent } from "@/lib/events/log";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    const body = await request.json().catch(() => null);
    const kind = body?.type === "sign_up" ? "sign_up" : "sign_in";
    const service = createServiceClient();
    let schoolId: string | null = null;
    let schoolName = "";
    if (service) {
      const membership = await service.from("school_members").select("school_id").eq("user_id", data.user.id).maybeSingle();
      const school = membership.data?.school_id
        ? await service.from("schools").select("id, name").eq("id", membership.data.school_id).maybeSingle()
        : await service.from("schools").select("id, name").eq("user_id", data.user.id).maybeSingle();
      schoolId = school.data?.id ?? null;
      schoolName = school.data?.name ?? "";
    }
    await logPlatformEvent({
      eventType: kind,
      actorUserId: data.user.id,
      actorEmail: data.user.email ?? "",
      schoolId,
      schoolName,
      summary: kind === "sign_up" ? "A new account signed up." : "A user signed in.",
      source: "app",
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
