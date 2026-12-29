export type PendingSchool = {
  name: string;
  adminName: string;
  phone: string;
  email: string;
  term: string;
  academicYear: string;
};

const PENDING_KEY = "slgh.pending-school.v1";

export function pendingSchoolMetadata(school: PendingSchool): { pending_school: Record<string, string> } {
  return {
    pending_school: {
      name: school.name.trim(),
      admin_name: school.adminName.trim(),
      phone: school.phone.trim(),
      email: school.email.trim(),
      term: school.term.trim(),
      academic_year: school.academicYear.trim(),
    },
  };
}

export function parsePendingSchool(value: unknown): PendingSchool | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const nested = source.pending_school && typeof source.pending_school === "object"
    ? (source.pending_school as Record<string, unknown>)
    : source;
  const name = text(nested.name ?? nested.school_name);
  const term = text(nested.term ?? nested.school_term);
  const academicYear = text(nested.academicYear ?? nested.academic_year ?? nested.school_academic_year);
  if (!name || !term || !academicYear) return null;
  if (name.length > 160 || term.length > 40 || academicYear.length > 32) return null;
  return {
    name,
    adminName: text(nested.adminName ?? nested.admin_name).slice(0, 160),
    phone: text(nested.phone).slice(0, 40),
    email: text(nested.email).slice(0, 320),
    term,
    academicYear,
  };
}

export function savePendingSchool(school: PendingSchool): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(PENDING_KEY, JSON.stringify(school));
}

export function readPendingSchool(): PendingSchool | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    return parsePendingSchool(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function clearPendingSchool(): void {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(PENDING_KEY);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
