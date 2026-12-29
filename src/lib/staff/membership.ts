import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSchoolRole, type SchoolRole } from "@/lib/staff/roles";

export type Membership = {
  schoolId: string;
  role: SchoolRole;
  userId: string;
  fullName: string;
  email: string;
};

export async function loadMembership(
  supabase: SupabaseClient,
  userId: string,
): Promise<Membership | null> {
  const member = await supabase
    .from("school_members")
    .select("school_id, role, user_id, full_name, email")
    .eq("user_id", userId)
    .maybeSingle();
  if (!member.error && member.data?.school_id && isSchoolRole(String(member.data.role))) {
    return {
      schoolId: member.data.school_id as string,
      role: member.data.role as SchoolRole,
      userId,
      fullName: String(member.data.full_name ?? ""),
      email: String(member.data.email ?? ""),
    };
  }

  const school = await supabase.from("schools").select("id, admin_name, email").eq("user_id", userId).maybeSingle();
  if (school.error || !school.data?.id) return null;
  return {
    schoolId: school.data.id as string,
    role: "owner",
    userId,
    fullName: String(school.data.admin_name ?? ""),
    email: String(school.data.email ?? ""),
  };
}

export async function requireWriter(supabase: SupabaseClient, userId: string): Promise<Membership> {
  const membership = await loadMembership(supabase, userId);
  if (!membership) throw new Error("Create your school first.");
  if (membership.role === "viewer") {
    throw new Error("This login can view and export, but cannot change the roll or record payments.");
  }
  return membership;
}

export async function requireOwner(supabase: SupabaseClient, userId: string): Promise<Membership> {
  const membership = await loadMembership(supabase, userId);
  if (!membership) throw new Error("Create your school first.");
  if (membership.role !== "owner") {
    throw new Error("Only the owner can change the school payout account.");
  }
  return membership;
}
