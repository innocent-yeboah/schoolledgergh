import { NextResponse } from "next/server";
import { completePendingSchoolRegistration } from "@/lib/auth/complete-registration";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const pending = body && typeof body === "object" ? (body as { pending?: unknown }).pending : undefined;
    const result = await completePendingSchoolRegistration(pending);
    return NextResponse.json({
      schoolId: result.schoolId,
      created: result.created,
      hasSchool: result.hasSchool,
    });
  } catch {
    return NextResponse.json({ error: "The school registration could not be completed." }, { status: 503 });
  }
}
