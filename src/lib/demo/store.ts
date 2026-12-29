import { suggestedAcademicPeriod } from "@/lib/academic";
import {
  DEFAULT_FEEDING_FEE,
  DEFAULT_TPL_PAYMENT,
  DEFAULT_TPL_REMINDER,
  buildStudentViews,
  defaultClassFees,
  normalizePayment,
  normalizeStudent,
  studentName,
  studentRemovalBlock,
  termScope,
  validateNewStudent,
  validatePayment,
  validateVoidReason,
} from "@/lib/domain";
import { createId, createTxnId, todayISO } from "@/lib/format";
import type { StatementProvider } from "@/lib/momo/parse";
import type { StatementImportRecord } from "@/lib/momo/types";
import { resetDemoPayout } from "@/lib/demo/payout";
import { canWriteLedger, type SchoolMember, type SchoolRole } from "@/lib/staff/roles";
import { studentMatchKey } from "@/lib/students/preview";
import type {
  FeedingRecord,
  LedgerSnapshot,
  MessageRecord,
  NewMessageInput,
  NewPaymentInput,
  NewSchoolInput,
  NewStudentInput,
  PaymentRecord,
  SchoolProfile,
  StudentRecord,
} from "@/lib/types";

const KEY = "slgh.demo.school.v1";
const IMPORT_KEY = "slgh.demo.momo-imports.v1";
const ROLE_KEY = "slgh.demo.role.v1";
const STAFF_KEY = "slgh.demo.staff.v1";

export function createDemoSnapshot(now = new Date()): LedgerSnapshot {
  const period = suggestedAcademicPeriod(now);
  const school: SchoolProfile = {
    id: "demo-school",
    userId: "demo-user",
    name: "Bright Future Academy",
    adminName: "Adwoa Mensah",
    phone: "0244123456",
    email: "demo@brightfuture.edu.gh",
    address: "East Legon, Accra",
    motto: "Excellence through discipline",
    term: period.term,
    academicYear: period.academicYear,
    feedingFee: DEFAULT_FEEDING_FEE,
    classFees: defaultClassFees(),
    tplPayment: DEFAULT_TPL_PAYMENT,
    tplReminder: DEFAULT_TPL_REMINDER,
    momoNumber: "0244123456",
    momoMerchantName: "Bright Future Academy",
  };
  const students: StudentRecord[] = [
    student("S-KOJO", school.id, "Kojo", "Mensah", "Basic 4", "Male", "Akua Mensah", "0244001100", "akua@example.com", 400),
    student("S-AMA", school.id, "Ama", "Owusu", "Basic 2", "Female", "Yaa Owusu", "0202002200", "yaa@example.com", 350),
    student("S-ESI", school.id, "Esi", "Boateng", "KG 1", "Female", "Kwame Boateng", "0555003300", "", 300),
    student("S-YAW", school.id, "Yaw", "Darko", "Basic 6", "Male", "Abena Darko", "0277004400", "abena.darko@example.com", 400),
    student("S-ABE", school.id, "Abena", "Sarpong", "Creche", "Female", "Kweku Sarpong", "0244112233", "", 250),
    student("S-KOF", school.id, "Kofi", "Asare", "Basic 9", "Male", "Efua Asare", "0501239876", "efua@example.com", 500),
  ];
  const day = todayISO(now);
  const payments: PaymentRecord[] = [
    payment("P-KOJO", "S-KOJO", "Kojo Mensah", "Basic 4", 400, "Cash", day, "SL-DEMO-KOJO", "", school.term, school.academicYear),
    payment("P-AMA", "S-AMA", "Ama Owusu", "Basic 2", 100, "MTN Mobile Money", day, "SL-DEMO-AMA", "First instalment", school.term, school.academicYear),
    payment("P-YAW", "S-YAW", "Yaw Darko", "Basic 6", 200, "Bank Transfer", day, "SL-DEMO-YAW", "", school.term, school.academicYear),
    payment("P-ABE", "S-ABE", "Abena Sarpong", "Creche", 250, "Telecel", day, "SL-DEMO-ABE", "", school.term, school.academicYear),
  ];
  const feeding: FeedingRecord[] = [
    { id: "F-KOJO", studentId: "S-KOJO", feedDate: day },
    { id: "F-AMA", studentId: "S-AMA", feedDate: day },
  ];
  const messages: MessageRecord[] = [
    {
      id: "M-1",
      channel: "whatsapp",
      messageType: "reminder",
      recipient: "Kwame Boateng",
      studentLabel: "Esi Boateng",
      txnId: "",
      status: "opened",
      createdAt: now.toISOString(),
    },
  ];
  return { school, students, payments, feeding, messages };
}

function student(
  id: string,
  schoolId: string,
  firstName: string,
  lastName: string,
  className: string,
  gender: string,
  parentName: string,
  parentPhone: string,
  parentEmail: string,
  termFee: number,
): StudentRecord {
  return { id, schoolId, firstName, lastName, className, gender, parentName, parentPhone, parentEmail, termFee, archivedAt: null, portalPayRef: `SLP-${id.replace(/[^A-Z0-9]/gi, "").slice(-8).toUpperCase().padEnd(8, "X")}` };
}

function payment(
  id: string,
  studentId: string,
  studentNameValue: string,
  className: string,
  amount: number,
  method: string,
  paidOn: string,
  txnId: string,
  notes = "",
  term = "",
  academicYear = "",
): PaymentRecord {
  return {
    id,
    studentId,
    studentName: studentNameValue,
    className,
    amount,
    method,
    paidOn,
    txnId,
    notes,
    createdAt: new Date().toISOString(),
    term,
    academicYear,
    status: "recorded",
    voidReason: "",
    voidedAt: null,
    voidedBy: null,
    recordedBy: "demo-user",
  };
}

export class DemoLedger {
  private snapshot: LedgerSnapshot;

  constructor() {
    this.snapshot = read() ?? createDemoSnapshot();
    this.persist();
  }

  load(): LedgerSnapshot {
    return structuredClone(this.snapshot);
  }

  role(): SchoolRole {
    return readRole();
  }

  members(): SchoolMember[] {
    return readStaff();
  }

  setRole(role: SchoolRole): void {
    localStorage.setItem(ROLE_KEY, role);
  }

  saveSchool(school: SchoolProfile): SchoolProfile {
    if (!this.snapshot.school) throw new Error("Create the school before saving settings.");
    this.snapshot.school = {
      ...school,
      id: this.snapshot.school.id,
      userId: this.snapshot.school.userId,
      momoNumber: school.momoNumber ?? "",
      momoMerchantName: school.momoMerchantName ?? "",
    };
    this.persist();
    return structuredClone(this.snapshot.school);
  }

  createSchool(input: NewSchoolInput): SchoolProfile {
    const school: SchoolProfile = {
      id: "demo-school",
      userId: "demo-user",
      name: input.name.trim(),
      adminName: input.adminName.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      address: input.address.trim(),
      motto: input.motto.trim(),
      term: input.term.trim(),
      academicYear: input.academicYear.trim(),
      feedingFee: input.feedingFee,
      classFees: defaultClassFees(),
      tplPayment: DEFAULT_TPL_PAYMENT,
      tplReminder: DEFAULT_TPL_REMINDER,
      momoNumber: "",
      momoMerchantName: "",
    };
    if (!school.name) throw new Error("School name is required.");
    this.snapshot.school = school;
    this.persist();
    return structuredClone(school);
  }

  addStudent(input: NewStudentInput): StudentRecord {
    this.assertWriter();
    const school = this.requireSchool();
    const { termFee } = validateNewStudent(school, input);
    const row: StudentRecord = {
      id: createId("S"),
      schoolId: school.id,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      className: input.className,
      gender: input.gender,
      parentName: input.parentName.trim(),
      parentPhone: input.parentPhone.trim(),
      parentEmail: input.parentEmail.trim(),
      termFee,
      archivedAt: null,
      portalPayRef: `SLP-${createId("R").replace(/[^A-Z0-9]/gi, "").slice(-10).toUpperCase()}`,
    };
    this.snapshot.students.push(row);
    this.persist();
    return structuredClone(row);
  }

  removeStudent(id: string): void {
    const existing = this.snapshot.students.find((item) => item.id === id);
    if (!existing) throw new Error("That student is no longer on the roll.");
    const block = studentRemovalBlock(id, this.snapshot.payments);
    if (block) throw new Error(block);
    this.snapshot.students = this.snapshot.students.filter((item) => item.id !== id);
    this.snapshot.feeding = this.snapshot.feeding.filter((item) => item.studentId !== id);
    this.persist();
  }

  archiveStudent(id: string): void {
    this.assertWriter();
    const existing = this.snapshot.students.find((item) => item.id === id);
    if (!existing) throw new Error("That student is no longer on the roll.");
    if (existing.archivedAt) throw new Error("That student is already archived.");
    existing.archivedAt = new Date().toISOString();
    this.persist();
  }

  restoreStudent(id: string): void {
    const existing = this.snapshot.students.find((item) => item.id === id);
    if (!existing) throw new Error("That student is no longer on the roll.");
    existing.archivedAt = null;
    this.persist();
  }

  voidPayment(id: string, reason: string): void {
    this.assertWriter();
    const voidReason = validateVoidReason(reason);
    const payment = this.snapshot.payments.find((item) => item.id === id);
    if (!payment) throw new Error("That payment is not on this ledger.");
    if (payment.status === "void") throw new Error("That payment is already void.");
    payment.status = "void";
    payment.voidReason = voidReason;
    payment.voidedAt = new Date().toISOString();
    payment.voidedBy = this.snapshot.school?.userId ?? "demo-user";
    this.persist();
  }

  recordPayment(input: NewPaymentInput): PaymentRecord {
    this.assertWriter();
    const school = this.requireSchool();
    const view = buildStudentViews(this.snapshot.students, this.snapshot.payments, termScope(school)).find((item) => item.id === input.studentId);
    if (!view) throw new Error("Choose a student who is still enrolled.");
    if (view.archivedAt) throw new Error("This student is archived. Restore them before recording a payment.");
    const validated = validatePayment(view, input);
    const txnId = validated.txnId || createTxnId();
    if (this.snapshot.payments.some((item) => item.txnId === txnId)) {
      throw new Error("That transaction ID has already been used.");
    }
    const row: PaymentRecord = {
      id: createId("P"),
      studentId: view.id,
      studentName: studentName(view),
      className: view.className,
      amount: validated.amount,
      method: input.method,
      paidOn: input.paidOn,
      txnId,
      notes: input.notes.trim(),
      createdAt: new Date().toISOString(),
      term: school.term,
      academicYear: school.academicYear,
      status: "recorded",
      voidReason: "",
      voidedAt: null,
      voidedBy: null,
      recordedBy: readRole() === "bursar" ? "demo-bursar" : "demo-user",
    };
    this.snapshot.payments.push(row);
    this.persist();
    return structuredClone(row);
  }

  markFeeding(studentId: string, date: string): "marked" | "already" {
    this.assertWriter();
    const student = this.snapshot.students.find((item) => item.id === studentId);
    if (!student) throw new Error("That student is no longer enrolled.");
    if (student.archivedAt) throw new Error("This student is archived. Restore them before marking feeding.");
    if (this.snapshot.feeding.some((item) => item.studentId === studentId && item.feedDate === date)) return "already";
    this.snapshot.feeding.push({ id: createId("F"), studentId, feedDate: date });
    this.persist();
    return "marked";
  }

  markAllFeeding(date: string): { marked: number; already: number } {
    let marked = 0;
    let already = 0;
    for (const student of this.snapshot.students) {
      if (student.archivedAt) continue;
      const result = this.markFeeding(student.id, date);
      if (result === "marked") marked += 1;
      else already += 1;
    }
    return { marked, already };
  }

  logMessage(input: NewMessageInput): MessageRecord {
    this.requireSchool();
    const row: MessageRecord = {
      id: createId("M"),
      channel: input.channel,
      messageType: input.messageType,
      recipient: input.recipient,
      studentLabel: input.studentLabel,
      txnId: input.txnId,
      status: input.status,
      createdAt: new Date().toISOString(),
    };
    this.snapshot.messages.unshift(row);
    this.snapshot.messages = this.snapshot.messages.slice(0, 100);
    this.persist();
    return structuredClone(row);
  }

  listStatementImports(): StatementImportRecord[] {
    return readImports();
  }

  saveStatementImport(input: {
    fileName: string;
    provider: StatementProvider;
    rowCount: number;
    matchedCount: number;
    postedCount: number;
    skippedCount: number;
    alreadyRecordedCount: number;
  }): StatementImportRecord {
    const row: StatementImportRecord = {
      id: createId("IMP"),
      fileName: input.fileName,
      provider: input.provider,
      rowCount: input.rowCount,
      matchedCount: input.matchedCount,
      postedCount: input.postedCount,
      skippedCount: input.skippedCount,
      alreadyRecordedCount: input.alreadyRecordedCount,
      createdAt: new Date().toISOString(),
    };
    const next = [row, ...readImports()].slice(0, 20);
    localStorage.setItem(IMPORT_KEY, JSON.stringify(next));
    return row;
  }

  importStudents(rows: Array<Record<string, unknown>>): { createdCount: number; skippedCount: number; duplicateCount: number } {
    this.assertWriter();
    const school = this.requireSchool();
    let createdCount = 0;
    let skippedCount = 0;
    let duplicateCount = 0;
    const seen = new Set(this.snapshot.students.map((student) => studentMatchKey(student.firstName, student.lastName, student.className, student.parentPhone)));
    for (const row of rows) {
      if (row.skip) {
        skippedCount += 1;
        continue;
      }
      const firstName = String(row.firstName ?? "").trim();
      const lastName = String(row.lastName ?? "").trim();
      const className = String(row.className ?? "").trim();
      const parentName = String(row.parentName ?? "").trim();
      const parentPhone = String(row.parentPhone ?? "").trim();
      const key = studentMatchKey(firstName, lastName, className, parentPhone);
      if (seen.has(key)) {
        duplicateCount += 1;
        continue;
      }
      try {
        this.addStudent({
          firstName,
          lastName,
          className,
          gender: String(row.gender ?? ""),
          parentName,
          parentPhone,
          parentEmail: String(row.parentEmail ?? ""),
          termFee: typeof row.termFee === "number" ? row.termFee : null,
        });
        seen.add(key);
        createdCount += 1;
      } catch {
        skippedCount += 1;
      }
    }
    void school;
    return { createdCount, skippedCount, duplicateCount };
  }

  inviteStaff(email: string, role: SchoolRole, fullName: string): void {
    if (readRole() !== "owner") throw new Error("Only the owner can manage staff.");
    const staff = readStaff();
    staff.push({
      id: `demo-${email}`,
      userId: `demo-${email}`,
      schoolId: "demo-school",
      role,
      fullName,
      email,
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(STAFF_KEY, JSON.stringify(staff));
  }

  changeStaffRole(memberId: string, role: SchoolRole): void {
    if (readRole() !== "owner") throw new Error("Only the owner can manage staff.");
    const staff = readStaff().map((member) => (member.id === memberId && member.role !== "owner" ? { ...member, role } : member));
    localStorage.setItem(STAFF_KEY, JSON.stringify(staff));
  }

  removeStaff(memberId: string): void {
    if (readRole() !== "owner") throw new Error("Only the owner can manage staff.");
    localStorage.setItem(STAFF_KEY, JSON.stringify(readStaff().filter((member) => member.id !== memberId || member.role === "owner")));
  }

  reset(): void {
    this.snapshot = createDemoSnapshot();
    localStorage.removeItem(IMPORT_KEY);
    localStorage.removeItem(ROLE_KEY);
    localStorage.removeItem(STAFF_KEY);
    resetDemoPayout();
    this.persist();
  }

  private assertWriter(): void {
    if (!canWriteLedger(readRole())) {
      throw new Error("This login can view and export, but cannot change the roll or record payments.");
    }
  }

  private requireSchool(): SchoolProfile {
    if (!this.snapshot.school) throw new Error("Save the school profile first.");
    return this.snapshot.school;
  }

  private persist(): void {
    localStorage.setItem(KEY, JSON.stringify(this.snapshot));
  }
}

function readImports(): StatementImportRecord[] {
  try {
    const raw = localStorage.getItem(IMPORT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StatementImportRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readRole(): SchoolRole {
  try {
    const value = localStorage.getItem(ROLE_KEY);
    if (value === "bursar" || value === "viewer" || value === "owner") return value;
  } catch {
    // Demo role stays owner.
  }
  return "owner";
}

function readStaff(): SchoolMember[] {
  const owner: SchoolMember = {
    id: "demo-owner",
    userId: "demo-user",
    schoolId: "demo-school",
    role: "owner",
    fullName: "Adwoa Mensah",
    email: "demo@brightfuture.edu.gh",
    createdAt: new Date().toISOString(),
  };
  try {
    const raw = localStorage.getItem(STAFF_KEY);
    const extra = raw ? (JSON.parse(raw) as SchoolMember[]) : [];
    return [owner, ...(Array.isArray(extra) ? extra.filter((member) => member.role !== "owner") : [])];
  } catch {
    return [owner];
  }
}

function read(): LedgerSnapshot | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LedgerSnapshot;
    if (!parsed.school || !Array.isArray(parsed.students) || !Array.isArray(parsed.payments)) return null;
    const school = parsed.school;
    return {
      school: {
        ...school,
        momoNumber: school.momoNumber ?? "",
        momoMerchantName: school.momoMerchantName ?? "",
      },
      students: parsed.students.map(normalizeStudent),
      payments: parsed.payments.map((payment) =>
        normalizePayment({
          ...payment,
          term: payment.term || school.term,
          academicYear: payment.academicYear || school.academicYear,
        }),
      ),
      feeding: Array.isArray(parsed.feeding) ? parsed.feeding : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return null;
  }
}
