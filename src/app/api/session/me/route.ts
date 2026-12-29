import { NextResponse } from "next/server";
import { completePendingSchoolRegistration } from "@/lib/auth/complete-registration";
import { resolvePlatformAdmin } from "@/lib/auth/platform-role";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return NextResponse.json({ signedIn: false, admin: false, hasSchool: false }, { status: 401 });
    }

    const completed = await completePendingSchoolRegistration();
    const email = data.user.email?.toLowerCase() ?? "";
    const decision = await resolvePlatformAdmin({ email, userId: data.user.id });
    return NextResponse.json({
      signedIn: true,
      admin: decision.admin,
      hasSchool: completed.hasSchool,
      schoolId: completed.schoolId,
    });
  } catch {
    return NextResponse.json({ signedIn: false, admin: false, hasSchool: false }, { status: 503 });
  }
}
