import { NextResponse } from "next/server";
import { logPlatformEvent } from "@/lib/events/log";
import { inviteOutcome, inviteRedirect, parseInviteRequest } from "@/lib/staff/invite-flow";
import { loadMembership } from "@/lib/staff/membership";
import { canManageStaff, isInviteRole, isSchoolRole } from "@/lib/staff/roles";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

async function ownerContext() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { error: NextResponse.json({ error: "Sign in required." }, { status: 401 }) };
  const membership = await loadMembership(supabase, data.user.id);
  if (!membership || !canManageStaff(membership.role)) {
    return { error: NextResponse.json({ error: "Only the owner can manage staff." }, { status: 403 }) };
  }
  const service = createServiceClient();
  if (!service) return { error: NextResponse.json({ error: "The server secret key is not configured." }, { status: 503 }) };
  return { supabase, service, user: data.user, membership };
}

export async function GET() {
  try {
    const ctx = await ownerContext();
    if ("error" in ctx && ctx.error) return ctx.error;
    const { supabase, membership } = ctx as Exclude<typeof ctx, { error: NextResponse }>;
    const [members, invites] = await Promise.all([
      supabase.from("school_members").select("id, user_id, role, full_name, email, created_at").eq("school_id", membership.schoolId).order("created_at"),
      supabase.from("school_invites").select("id, email, role, status, expires_at, created_at").eq("school_id", membership.schoolId).order("created_at", { ascending: false }),
    ]);
    if (members.error) return NextResponse.json({ error: members.error.message }, { status: 500 });
    if (invites.error) return NextResponse.json({ error: invites.error.message }, { status: 500 });
    return NextResponse.json({ members: members.data ?? [], invites: invites.data ?? [] });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Staff could not be loaded." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await ownerContext();
    if ("error" in ctx && ctx.error) return ctx.error;
    const { service, user, membership } = ctx as Exclude<typeof ctx, { error: NextResponse }>;
    const invite = parseInviteRequest(await request.json().catch(() => null));
    const origin = new URL(request.url).origin;

    const existingMember = await service.from("school_members").select("id").eq("email", invite.email).maybeSingle();
    if (existingMember.data) return NextResponse.json({ error: "That email already belongs to a school login." }, { status: 400 });

    await service.from("school_invites").update({ status: "revoked" }).eq("school_id", membership.schoolId).eq("status", "pending").ilike("email", invite.email);

    const inserted = await service
      .from("school_invites")
      .insert({
        school_id: membership.schoolId,
        email: invite.email,
        role: invite.role,
        invited_by: user.id,
        status: "pending",
      })
      .select("id")
      .single();
    if (inserted.error) return NextResponse.json({ error: inserted.error.message }, { status: 400 });

    const redirectTo = inviteRedirect(origin);
    let emailed = false;
    let fallbackLink: string | null = null;
    let alreadyRegistered = false;

    const invited = await service.auth.admin.inviteUserByEmail(invite.email, {
      data: { full_name: invite.fullName, staff_invite: true },
      redirectTo,
    });
    if (!invited.error) {
      emailed = true;
    } else {
      alreadyRegistered = /already|registered|exists/i.test(invited.error.message);
      const linkType = alreadyRegistered ? "magiclink" : "invite";
      const generated = await service.auth.admin.generateLink({
        type: linkType,
        email: invite.email,
        options: { redirectTo, data: { full_name: invite.fullName, staff_invite: true } },
      });
      fallbackLink = generated.data?.properties?.action_link ?? null;
      if (!generated.error && fallbackLink && alreadyRegistered) {
        const otp = await service.auth.signInWithOtp({
          email: invite.email,
          options: { emailRedirectTo: redirectTo, shouldCreateUser: false },
        });
        emailed = !otp.error;
      }
    }

    const school = await service.from("schools").select("name").eq("id", membership.schoolId).maybeSingle();
    await logPlatformEvent({
      eventType: "staff_invited",
      actorUserId: user.id,
      actorEmail: user.email ?? "",
      schoolId: membership.schoolId,
      schoolName: school.data?.name ?? "",
      summary: `${invite.email} was invited as ${invite.role}.`,
      metadata: { email: invite.email, role: invite.role },
    });

    return NextResponse.json(inviteOutcome({ emailed, fallbackLink, alreadyRegistered }));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The invite could not be sent." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await ownerContext();
    if ("error" in ctx && ctx.error) return ctx.error;
    const { service, user, membership } = ctx as Exclude<typeof ctx, { error: NextResponse }>;
    const body = await request.json().catch(() => null);
    const memberId = String(body?.memberId ?? "");
    const role = String(body?.role ?? "");
    if (!memberId || !isInviteRole(role)) return NextResponse.json({ error: "Choose a staff member and a role." }, { status: 400 });

    const member = await service.from("school_members").select("id, user_id, role, email").eq("id", memberId).eq("school_id", membership.schoolId).maybeSingle();
    if (!member.data) return NextResponse.json({ error: "That staff member is not on this school." }, { status: 404 });
    if (member.data.role === "owner" || !isSchoolRole(String(member.data.role))) {
      return NextResponse.json({ error: "The owner role cannot be changed here." }, { status: 400 });
    }

    const updated = await service.from("school_members").update({ role }).eq("id", memberId);
    if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 400 });

    await logPlatformEvent({
      eventType: "staff_role_changed",
      actorUserId: user.id,
      actorEmail: user.email ?? "",
      schoolId: membership.schoolId,
      summary: `${member.data.email} is now ${role}.`,
      metadata: { member_id: memberId, role },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The role could not be changed." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await ownerContext();
    if ("error" in ctx && ctx.error) return ctx.error;
    const { service, user, membership } = ctx as Exclude<typeof ctx, { error: NextResponse }>;
    const body = await request.json().catch(() => null);
    const memberId = typeof body?.memberId === "string" ? body.memberId : "";
    const inviteId = typeof body?.inviteId === "string" ? body.inviteId : "";

    if (inviteId) {
      const revoked = await service.from("school_invites").update({ status: "revoked" }).eq("id", inviteId).eq("school_id", membership.schoolId).eq("status", "pending");
      if (revoked.error) return NextResponse.json({ error: revoked.error.message }, { status: 400 });
      return NextResponse.json({ ok: true });
    }

    if (!memberId) return NextResponse.json({ error: "Choose a staff member to remove." }, { status: 400 });
    const member = await service.from("school_members").select("id, user_id, role, email").eq("id", memberId).eq("school_id", membership.schoolId).maybeSingle();
    if (!member.data) return NextResponse.json({ error: "That staff member is not on this school." }, { status: 404 });
    if (member.data.role === "owner") return NextResponse.json({ error: "The owner cannot be removed." }, { status: 400 });

    const removed = await service.from("school_members").delete().eq("id", memberId);
    if (removed.error) return NextResponse.json({ error: removed.error.message }, { status: 400 });

    await logPlatformEvent({
      eventType: "staff_removed",
      actorUserId: user.id,
      actorEmail: user.email ?? "",
      schoolId: membership.schoolId,
      summary: `${member.data.email} was removed from the school.`,
      metadata: { member_id: memberId },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Access could not be removed." }, { status: 400 });
  }
}
