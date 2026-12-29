import { NextResponse } from "next/server";
import { issuePortalLink, listActivePortalStudentIds, revokePortalLink } from "@/lib/portal/links";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET() {
  const auth = await signedInClient();
  if (auth.error) return auth.error;
  try {
    const studentIds = await listActivePortalStudentIds(auth.supabase);
    return NextResponse.json({ studentIds });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load parent links." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await signedInClient();
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const action = typeof body?.action === "string" ? body.action : "issue";
  const origin = new URL(request.url).origin;

  try {
    if (action === "revoke") {
      const studentId = typeof body?.studentId === "string" ? body.studentId : "";
      if (!studentId) return NextResponse.json({ error: "Choose a student." }, { status: 400 });
      await revokePortalLink(auth.supabase, studentId);
      return NextResponse.json({ ok: true });
    }

    if (action === "bulk") {
      const ids = Array.isArray(body?.studentIds) ? body.studentIds.filter((id: unknown) => typeof id === "string") : [];
      if (!ids.length) return NextResponse.json({ error: "No students with a balance were selected." }, { status: 400 });
      const links = [];
      for (const studentId of ids) {
        const active = await auth.supabase
          .from("parent_portal_links")
          .select("id")
          .eq("student_id", studentId)
          .is("revoked_at", null)
          .maybeSingle();
        const issued = await issuePortalLink(auth.supabase, {
          studentId,
          origin,
          rotate: Boolean(active.data),
        });
        links.push(issued);
      }
      return NextResponse.json({ links });
    }

    const studentId = typeof body?.studentId === "string" ? body.studentId : "";
    if (!studentId) return NextResponse.json({ error: "Choose a student." }, { status: 400 });
    const issued = await issuePortalLink(auth.supabase, {
      studentId,
      origin,
      rotate: action === "rotate" || body?.rotate === true,
    });
    return NextResponse.json(issued);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The parent link could not be saved." }, { status: 400 });
  }
}

async function signedInClient() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return { supabase, error: NextResponse.json({ error: "Sign in required." }, { status: 401 }) };
    }
    return { supabase, error: null };
  } catch {
    return {
      supabase: null as never,
      error: NextResponse.json({ error: "Supabase is not configured." }, { status: 503 }),
    };
  }
}
