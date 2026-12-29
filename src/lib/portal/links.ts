import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createPortalToken, hashPortalToken, portalPath } from "@/lib/portal/token";

export type IssuedPortalLink = {
  studentId: string;
  urlPath: string;
  expiresAt: string | null;
  rotated: boolean;
};

export async function issuePortalLink(
  supabase: SupabaseClient,
  input: { studentId: string; origin: string; rotate?: boolean },
): Promise<IssuedPortalLink & { url: string }> {
  const student = await supabase
    .from("students")
    .select("id, archived_at, school_id, user_id")
    .eq("id", input.studentId)
    .maybeSingle();
  if (student.error) throw new Error(student.error.message);
  if (!student.data) throw new Error("That student is not on your roll.");
  if (student.data.archived_at) throw new Error("Restore this student before sending a parent link.");

  const active = await supabase
    .from("parent_portal_links")
    .select("id, expires_at")
    .eq("student_id", input.studentId)
    .is("revoked_at", null)
    .maybeSingle();
  if (active.error) throw new Error(active.error.message);

  let rotated = false;
  if (active.data) {
    if (!input.rotate) {
      throw new Error("A parent link is already active. Create a new one if the parent lost it. The old link will stop working.");
    }
    const revoked = await supabase
      .from("parent_portal_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", active.data.id)
      .is("revoked_at", null);
    if (revoked.error) throw new Error(revoked.error.message);
    rotated = true;
  }

  const token = createPortalToken();
  const inserted = await supabase
    .from("parent_portal_links")
    .insert({
      school_id: student.data.school_id,
      user_id: (await supabase.auth.getUser()).data.user?.id ?? student.data.user_id,
      student_id: input.studentId,
      token_hash: hashPortalToken(token),
    })
    .select("expires_at")
    .single();
  if (inserted.error) throw new Error(inserted.error.message);

  const urlPath = portalPath(token);
  return {
    studentId: input.studentId,
    urlPath,
    url: `${input.origin}${urlPath}`,
    expiresAt: inserted.data.expires_at ?? null,
    rotated,
  };
}

export async function revokePortalLink(supabase: SupabaseClient, studentId: string): Promise<void> {
  const updated = await supabase
    .from("parent_portal_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("student_id", studentId)
    .is("revoked_at", null)
    .select("id");
  if (updated.error) throw new Error(updated.error.message);
  if (!updated.data?.length) throw new Error("There is no active parent link to revoke.");
}

export async function listActivePortalStudentIds(supabase: SupabaseClient): Promise<string[]> {
  const result = await supabase.from("parent_portal_links").select("student_id").is("revoked_at", null);
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []).map((row) => row.student_id as string);
}
