import { roundMoney } from "@/lib/format";
import type { AdminSchool } from "@/lib/types";

export type SchoolRow = {
  id: string;
  user_id: string;
  name: string;
  admin_name: string;
  phone: string;
  email: string;
  address: string;
  term: string;
  academic_year: string;
  created_at: string;
};

export type StudentCountRow = { school_id: string; archived_at?: string | null };

export type PaymentTotalRow = {
  school_id: string;
  amount: number | string;
  term: string;
  academic_year: string;
  status: string;
};

export function summarizeSchools(
  schools: SchoolRow[],
  students: StudentCountRow[],
  payments: PaymentTotalRow[],
): AdminSchool[] {
  const studentCount = new Map<string, number>();
  for (const student of students) {
    if (student.archived_at) continue;
    studentCount.set(student.school_id, (studentCount.get(student.school_id) ?? 0) + 1);
  }
  const schoolById = new Map(schools.map((school) => [school.id, school]));
  const fees = new Map<string, number>();
  for (const payment of payments) {
    const school = schoolById.get(payment.school_id);
    if (!school) continue;
    if (payment.status !== "recorded") continue;
    if (payment.term !== school.term || payment.academic_year !== school.academic_year) continue;
    fees.set(payment.school_id, roundMoney((fees.get(payment.school_id) ?? 0) + Number(payment.amount)));
  }
  return [...schools]
    .map((school) => ({
      id: school.id,
      userId: school.user_id,
      name: school.name,
      adminName: school.admin_name,
      phone: school.phone,
      email: school.email,
      address: school.address,
      term: school.term,
      academicYear: school.academic_year,
      studentCount: studentCount.get(school.id) ?? 0,
      feesCollected: fees.get(school.id) ?? 0,
      createdAt: school.created_at,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
