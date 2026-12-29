export const SCHOOL_ROLES = ["owner", "bursar", "viewer"] as const;

export type SchoolRole = (typeof SCHOOL_ROLES)[number];

export const INVITE_ROLES = ["bursar", "viewer"] as const;

export type InviteRole = (typeof INVITE_ROLES)[number];

export type SchoolMember = {
  id: string;
  userId: string;
  schoolId: string;
  role: SchoolRole;
  fullName: string;
  email: string;
  createdAt: string;
};

export type SchoolInvite = {
  id: string;
  email: string;
  role: InviteRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  createdAt: string;
};

export function isSchoolRole(value: string): value is SchoolRole {
  return (SCHOOL_ROLES as readonly string[]).includes(value);
}

export function isInviteRole(value: string): value is InviteRole {
  return (INVITE_ROLES as readonly string[]).includes(value);
}

export function roleLabel(role: SchoolRole): string {
  if (role === "owner") return "Owner / Head";
  if (role === "bursar") return "Bursar";
  return "Viewer / Accountant";
}

export function canWriteLedger(role: SchoolRole | null | undefined): boolean {
  return role === "owner" || role === "bursar";
}

export function canManageStaff(role: SchoolRole | null | undefined): boolean {
  return role === "owner";
}

export function canEditSettings(role: SchoolRole | null | undefined): boolean {
  return role === "owner";
}

export function canManagePayout(role: SchoolRole | null | undefined): boolean {
  return role === "owner";
}

export function canImportStudents(role: SchoolRole | null | undefined): boolean {
  return canWriteLedger(role);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = normalizeEmail(value);
  return email.length >= 3 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function staffWriteBlock(role: SchoolRole | null | undefined): string | null {
  if (canWriteLedger(role)) return null;
  if (role === "viewer") return "This login can view and export, but cannot change the roll or record payments.";
  return "Sign in with a school staff account first.";
}
