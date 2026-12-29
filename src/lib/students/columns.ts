import { normalizeHeader } from "@/lib/momo/csv";

export const STUDENT_COLUMN_ROLES = [
  "fullName",
  "firstName",
  "lastName",
  "className",
  "parentName",
  "parentPhone",
  "parentEmail",
  "gender",
  "termFee",
  "studentId",
] as const;

export type StudentColumnRole = (typeof STUDENT_COLUMN_ROLES)[number];

export type StudentColumnMapping = Partial<Record<StudentColumnRole, number>>;

const ROLE_ALIASES: Record<StudentColumnRole, string[]> = {
  fullName: ["student name", "pupil name", "name", "full name", "student", "pupil", "learner name", "child name"],
  firstName: ["first name", "firstname", "given name", "other names", "student first name"],
  lastName: ["last name", "lastname", "surname", "family name", "student last name"],
  className: ["class", "class name", "classname", "grade", "level", "form", "current class"],
  parentName: [
    "parent name",
    "guardian name",
    "parent guardian",
    "parent guardian name",
    "guardian",
    "parent",
    "mother name",
    "father name",
    "sponsor",
  ],
  parentPhone: [
    "parent phone",
    "guardian phone",
    "phone",
    "phone number",
    "mobile",
    "mobile number",
    "contact",
    "parent contact",
    "guardian contact",
    "telephone",
    "tel",
    "whatsapp",
  ],
  parentEmail: ["parent email", "guardian email", "email", "e mail"],
  gender: ["gender", "sex"],
  termFee: ["term fee", "fee", "fees", "school fees", "amount"],
  studentId: ["student id", "id", "admission number", "admission no", "index number"],
};

export function detectStudentMapping(headers: string[]): StudentColumnMapping {
  const mapping: StudentColumnMapping = {};
  const used = new Set<number>();
  const normalized = headers.map((header) => normalizeHeader(header));

  for (const role of STUDENT_COLUMN_ROLES) {
    const aliases = ROLE_ALIASES[role];
    const index = normalized.findIndex((header, i) => !used.has(i) && aliases.includes(header));
    if (index >= 0) {
      mapping[role] = index;
      used.add(index);
    }
  }

  if (mapping.fullName != null && mapping.firstName == null && mapping.lastName == null) {
    // Combined name column is enough.
  } else if (mapping.fullName != null && (mapping.firstName != null || mapping.lastName != null)) {
    delete mapping.fullName;
  }

  return mapping;
}

export function mappingIsComplete(mapping: StudentColumnMapping): boolean {
  const hasName = mapping.fullName != null || (mapping.firstName != null && mapping.lastName != null);
  return hasName && mapping.className != null && mapping.parentName != null && mapping.parentPhone != null;
}

export const STUDENT_COLUMN_LABELS: Record<StudentColumnRole, string> = {
  fullName: "Student name",
  firstName: "First name",
  lastName: "Last name",
  className: "Class",
  parentName: "Parent / guardian name",
  parentPhone: "Parent phone",
  parentEmail: "Parent email",
  gender: "Gender",
  termFee: "Term fee",
  studentId: "Student ID",
};
