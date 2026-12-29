import { isInviteRole, isValidEmail, normalizeEmail, type InviteRole } from "@/lib/staff/roles";

export type InviteRequest = {
  email: string;
  role: InviteRole;
  fullName: string;
};

export function parseInviteRequest(body: unknown): InviteRequest {
  const source = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const email = normalizeEmail(String(source.email ?? ""));
  const role = String(source.role ?? "");
  const fullName = String(source.fullName ?? "").trim().slice(0, 160);
  if (!isValidEmail(email)) throw new Error("Enter a valid staff email.");
  if (!isInviteRole(role)) throw new Error("Choose Bursar or Viewer.");
  return { email, role, fullName };
}

export function inviteRedirect(origin: string): string {
  return `${origin}/auth/callback?next=/app`;
}

export type InviteSendResult = {
  emailed: boolean;
  fallbackLink: string | null;
  message: string;
};

export function inviteOutcome(input: { emailed: boolean; fallbackLink: string | null; alreadyRegistered: boolean }): InviteSendResult {
  if (input.emailed) {
    return {
      emailed: true,
      fallbackLink: input.fallbackLink,
      message: input.alreadyRegistered
        ? "A sign-in link was sent. They will join this school after they open it."
        : "An invitation email was sent. They will join this school after they accept it.",
    };
  }
  if (input.fallbackLink) {
    return {
      emailed: false,
      fallbackLink: input.fallbackLink,
      message: "The email could not be sent. Copy the invite link and share it with the staff member.",
    };
  }
  return {
    emailed: false,
    fallbackLink: null,
    message: "The invite was saved, but no email was sent. Ask them to sign in with that email.",
  };
}
