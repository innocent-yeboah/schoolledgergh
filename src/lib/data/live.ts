import { createClient } from "@/lib/supabase/client";
import {
  DEFAULT_FEEDING_FEE,
  DEFAULT_TPL_PAYMENT,
  DEFAULT_TPL_REMINDER,
  buildStudentViews,
  defaultClassFees,
  studentName,
  studentRemovalBlock,
  termScope,
  validateNewStudent,
  validatePayment,
  validateVoidReason,
} from "@/lib/domain";
import { prepareLedgerCacheForUser } from "@/lib/data/cache";
import { createId, createTxnId } from "@/lib/format";
import { clearPendingSchool, readPendingSchool } from "@/lib/mode";
import type { StatementImportRecord } from "@/lib/momo/types";
import type { StatementProvider } from "@/lib/momo/parse";
import { isSchoolRole, type SchoolMember, type SchoolRole } from "@/lib/staff/roles";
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

type SchoolRow = {
  id: string;
  user_id: string;
  name: string;
  admin_name: string;
  phone: string;
  email: string;
  address: string;
  motto: string;
  term: string;
  academic_year: string;
  feeding_fee: number | string;
  class_fees: unknown;
  tpl_payment: string;
  tpl_reminder: string;
  momo_number?: string;
  momo_merchant_name?: string;
};

type StudentRow = {
  id: string;
  school_id: string;
  first_name: string;
  last_name: string;
  class_name: string;
  gender: string;
  parent_name: string;
  parent_phone: string;
  parent_email: string;
  term_fee: number | string;
  archived_at: string | null;
  portal_pay_ref?: string;
};

type PaymentRow = {
  id: string;
  user_id?: string | null;
  student_id: string | null;
  student_name: string;
  class_name: string;
  amount: number | string;
  method: string;
  paid_on: string;
  txn_id: string;
  notes: string;
  created_at: string;
  term: string;
  academic_year: string;
  status: PaymentRecord["status"];
  void_reason: string | null;
  voided_at: string | null;
  voided_by: string | null;
};

type FeedingRow = { id: string; student_id: string; feed_date: string };

type MessageRow = {
  id: string;
  channel: MessageRecord["channel"];
  message_type: string;
  recipient: string;
  student_label: string;
  txn_id: string;
  status: MessageRecord["status"];
  created_at: string;
};

type ImportRow = {
  id: string;
  file_name: string;
  provider: StatementProvider;
  row_count: number;
  matched_count: number;
  posted_count: number;
  skipped_count: number;
  already_recorded_count: number;
  created_at: string;
};

export class LiveLedger {
  private client = createClient();
  private userId = "";
  role: SchoolRole = "owner";
  members: SchoolMember[] = [];

  async load(): Promise<{ userId: string; snapshot: LedgerSnapshot; role: SchoolRole; members: SchoolMember[] }> {
    const user = await this.currentUser();
    prepareLedgerCacheForUser(user.id);
    this.userId = user.id;
    let school = await this.fetchSchool(user.id);
    if (!school) {
      school = await this.completePendingRegistration(user.id, user.email || "");
    }
    const schoolId = school?.id ?? "";
    const [students, payments, feeding, messages, members] = await Promise.all([
      this.fetchStudents(schoolId, user.id),
      this.fetchPayments(schoolId, user.id),
      this.fetchFeeding(schoolId, user.id),
      this.fetchMessages(schoolId, user.id),
      this.fetchMembers(schoolId),
    ]);
    this.members = members;
    return { userId: user.id, snapshot: { school, students, payments, feeding, messages }, role: this.role, members };
  }

  async saveSchool(school: SchoolProfile): Promise<SchoolProfile> {
    const { data, error } = await this.client
      .from("schools")
      .update(schoolToRow(school))
      .eq("id", school.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return mapSchool(data as SchoolRow);
  }

  async createSchool(input: NewSchoolInput): Promise<SchoolProfile> {
    const user = await this.currentUser();
    const existing = await this.fetchSchool(user.id);
    if (existing) throw new Error("This account already has a school. Edit it in Settings.");
    return this.insertSchool(user.id, input);
  }

  async addStudent(school: SchoolProfile, input: NewStudentInput): Promise<StudentRecord> {
    const { termFee } = validateNewStudent(school, input);
    const row = {
      id: createId("S"),
      school_id: school.id,
      user_id: this.userId || school.userId,
      first_name: input.firstName.trim(),
      last_name: input.lastName.trim(),
      class_name: input.className,
      gender: input.gender,
      parent_name: input.parentName.trim(),
      parent_phone: input.parentPhone.trim(),
      parent_email: input.parentEmail.trim(),
      term_fee: termFee,
      archived_at: null,
    };
    const { data, error } = await this.client.from("students").insert(row).select("*").single();
    if (error) throw new Error(error.message);
    return mapStudent(data as StudentRow);
  }

  async removeStudent(school: SchoolProfile, id: string): Promise<void> {
    const payments = await this.fetchPayments(school.id, school.userId);
    const block = studentRemovalBlock(id, payments);
    if (block) throw new Error(block);
    const { error } = await this.client.from("students").delete().eq("id", id).eq("school_id", school.id);
    if (error) throw new Error(studentDeleteError(error.message));
  }

  async archiveStudent(school: SchoolProfile, id: string): Promise<void> {
    const { data, error } = await this.client
      .from("students")
      .update({ archived_at: new Date().toISOString(), archived_by: this.userId || school.userId })
      .eq("id", id)
      .eq("school_id", school.id)
      .is("archived_at", null)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("That student is already archived, or they are not on this roll.");
  }

  async restoreStudent(school: SchoolProfile, id: string): Promise<void> {
    const { data, error } = await this.client
      .from("students")
      .update({ archived_at: null, archived_by: null })
      .eq("id", id)
      .eq("school_id", school.id)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("That student is not on this roll.");
  }

  async voidPayment(school: SchoolProfile, paymentId: string, reason: string): Promise<void> {
    const voidReason = validateVoidReason(reason);
    const { data, error } = await this.client
      .from("payments")
      .update({
        status: "void",
        void_reason: voidReason,
        voided_at: new Date().toISOString(),
        voided_by: this.userId || school.userId,
      })
      .eq("id", paymentId)
      .eq("school_id", school.id)
      .eq("status", "recorded")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("That payment is already void, or it is not on this school's ledger.");
  }

  async recordPayment(school: SchoolProfile, students: StudentRecord[], payments: PaymentRecord[], input: NewPaymentInput): Promise<PaymentRecord> {
    const view = buildStudentViews(students, payments, termScope(school)).find((item) => item.id === input.studentId);
    if (!view) throw new Error("Choose a student who is still enrolled.");
    if (view.archivedAt) throw new Error("This student is archived. Restore them before recording a payment.");
    const validated = validatePayment(view, input);
    const txnId = validated.txnId || createTxnId();
    const row = {
      id: createId("P"),
      school_id: school.id,
      user_id: this.userId || school.userId,
      student_id: view.id,
      student_name: studentName(view),
      class_name: view.className,
      amount: validated.amount,
      method: input.method,
      paid_on: input.paidOn,
      txn_id: txnId,
      notes: input.notes.trim(),
      term: school.term,
      academic_year: school.academicYear,
    };
    const { data, error } = await this.client.from("payments").insert(row).select("*").single();
    if (error) throw new Error(paymentWriteError(error.message));
    return mapPayment(data as PaymentRow);
  }

  async listStatementImports(school: SchoolProfile): Promise<StatementImportRecord[]> {
    const { data, error } = await this.client
      .from("statement_imports")
      .select("id, file_name, provider, row_count, matched_count, posted_count, skipped_count, already_recorded_count, created_at")
      .eq("school_id", school.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return ((data ?? []) as ImportRow[]).map(mapImport);
  }

  async saveStatementImport(
    school: SchoolProfile,
    input: {
      fileName: string;
      provider: StatementProvider;
      rowCount: number;
      matchedCount: number;
      postedCount: number;
      skippedCount: number;
      alreadyRecordedCount: number;
      rows: Array<{
        txnId: string;
        amount: number;
        paidOn: string;
        narration: string;
        payerPhone: string;
        studentId: string | null;
        outcome: "posted" | "skipped" | "already_recorded" | "unmatched";
        confidence: string;
        reason: string;
      }>;
    },
  ): Promise<StatementImportRecord> {
    const { data, error } = await this.client
      .from("statement_imports")
      .insert({
        school_id: school.id,
        user_id: this.userId || school.userId,
        file_name: input.fileName,
        provider: input.provider,
        row_count: input.rowCount,
        matched_count: input.matchedCount,
        posted_count: input.postedCount,
        skipped_count: input.skippedCount,
        already_recorded_count: input.alreadyRecordedCount,
      })
      .select("id, file_name, provider, row_count, matched_count, posted_count, skipped_count, already_recorded_count, created_at")
      .single();
    if (error) throw new Error(error.message);
    const saved = mapImport(data as ImportRow);
    if (input.rows.length) {
      const { error: rowError } = await this.client.from("statement_import_rows").insert(
        input.rows.map((row) => ({
          import_id: saved.id,
          school_id: school.id,
          user_id: this.userId || school.userId,
          txn_id: row.txnId,
          amount: row.amount,
          paid_on: row.paidOn,
          narration: row.narration.slice(0, 500),
          payer_phone: row.payerPhone.slice(0, 32),
          student_id: row.studentId,
          outcome: row.outcome,
          confidence: row.confidence,
          reason: row.reason.slice(0, 500),
        })),
      );
      if (rowError) throw new Error(rowError.message);
    }
    return saved;
  }

  async markFeeding(school: SchoolProfile, studentId: string, date: string): Promise<"marked" | "already"> {
    const { error } = await this.client.from("feeding_marks").insert({
      school_id: school.id,
      user_id: this.userId || school.userId,
      student_id: studentId,
      feed_date: date,
    });
    if (error) {
      if (error.code === "23505" || /duplicate|unique/i.test(error.message)) return "already";
      throw new Error(error.message);
    }
    return "marked";
  }

  async logMessage(school: SchoolProfile, input: NewMessageInput): Promise<void> {
    const { error } = await this.client.from("message_log").insert({
      school_id: school.id,
      user_id: this.userId || school.userId,
      channel: input.channel,
      message_type: input.messageType,
      recipient: input.recipient,
      student_label: input.studentLabel,
      txn_id: input.txnId,
      status: input.status,
    });
    if (error) throw new Error(error.message);
  }

  private async completePendingRegistration(userId: string, email: string): Promise<SchoolProfile | null> {
    const pending = readPendingSchool();
    try {
      const response = await fetch("/api/session/complete-registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending ? { pending } : {}),
      });
      if (response.ok) {
        const body = (await response.json()) as { hasSchool?: boolean };
        if (body.hasSchool) {
          clearPendingSchool();
          return this.fetchSchool(userId);
        }
      }
    } catch {
      // Fall back to the details saved on this device.
    }
    if (!pending) return null;
    const school = await this.insertSchool(userId, {
      name: pending.name,
      adminName: pending.adminName,
      phone: pending.phone,
      email: pending.email || email,
      address: "",
      motto: "",
      term: pending.term,
      academicYear: pending.academicYear,
      feedingFee: DEFAULT_FEEDING_FEE,
    });
    clearPendingSchool();
    return school;
  }

  private async insertSchool(userId: string, input: NewSchoolInput): Promise<SchoolProfile> {
    const { data, error } = await this.client
      .from("schools")
      .insert({
        user_id: userId,
        name: input.name.trim(),
        admin_name: input.adminName.trim(),
        phone: input.phone.trim(),
        email: input.email.trim(),
        address: input.address.trim(),
        motto: input.motto.trim(),
        term: input.term.trim(),
        academic_year: input.academicYear.trim(),
        feeding_fee: input.feedingFee,
        class_fees: defaultClassFees(),
        tpl_payment: DEFAULT_TPL_PAYMENT,
        tpl_reminder: DEFAULT_TPL_REMINDER,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return mapSchool(data as SchoolRow);
  }

  private async currentUser() {
    const { data, error } = await this.client.auth.getUser();
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error("Sign in required.");
    return data.user;
  }

  private async fetchSchool(userId: string): Promise<SchoolProfile | null> {
    const membership = await this.client
      .from("school_members")
      .select("school_id, role")
      .eq("user_id", userId)
      .maybeSingle();
    if (!membership.error && membership.data?.school_id) {
      this.role = isSchoolRole(String(membership.data.role)) ? (membership.data.role as SchoolRole) : "owner";
      const { data, error } = await this.client.from("schools").select("*").eq("id", membership.data.school_id).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? mapSchool(data as SchoolRow) : null;
    }
    const { data, error } = await this.client.from("schools").select("*").eq("user_id", userId).maybeSingle();
    if (error) throw new Error(error.message);
    this.role = "owner";
    return data ? mapSchool(data as SchoolRow) : null;
  }

  private async fetchMembers(schoolId: string): Promise<SchoolMember[]> {
    if (!schoolId) return [];
    const { data, error } = await this.client
      .from("school_members")
      .select("id, school_id, user_id, role, full_name, email, created_at")
      .eq("school_id", schoolId)
      .order("created_at");
    if (error) return [];
    return ((data ?? []) as Array<{ id: string; school_id: string; user_id: string; role: string; full_name: string; email: string; created_at: string }>)
      .filter((row) => isSchoolRole(row.role))
      .map((row) => ({
        id: row.id,
        schoolId: row.school_id,
        userId: row.user_id,
        role: row.role as SchoolRole,
        fullName: row.full_name,
        email: row.email,
        createdAt: row.created_at,
      }));
  }

  private async fetchStudents(schoolId: string, userId: string): Promise<StudentRecord[]> {
    let query = this.client.from("students").select("*").order("first_name");
    query = schoolId ? query.eq("school_id", schoolId) : query.eq("user_id", userId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return ((data ?? []) as StudentRow[]).map(mapStudent);
  }

  private async fetchPayments(schoolId: string, userId: string): Promise<PaymentRecord[]> {
    let query = this.client.from("payments").select("*").order("paid_on", { ascending: false });
    query = schoolId ? query.eq("school_id", schoolId) : query.eq("user_id", userId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return ((data ?? []) as PaymentRow[]).map(mapPayment);
  }

  private async fetchFeeding(schoolId: string, userId: string): Promise<FeedingRecord[]> {
    let query = this.client.from("feeding_marks").select("id, student_id, feed_date");
    query = schoolId ? query.eq("school_id", schoolId) : query.eq("user_id", userId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return ((data ?? []) as FeedingRow[]).map((row) => ({ id: row.id, studentId: row.student_id, feedDate: row.feed_date }));
  }

  private async fetchMessages(schoolId: string, userId: string): Promise<MessageRecord[]> {
    let query = this.client
      .from("message_log")
      .select("id, channel, message_type, recipient, student_label, txn_id, status, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    query = schoolId ? query.eq("school_id", schoolId) : query.eq("user_id", userId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return ((data ?? []) as MessageRow[]).map((row) => ({
      id: row.id,
      channel: row.channel,
      messageType: row.message_type,
      recipient: row.recipient,
      studentLabel: row.student_label,
      txnId: row.txn_id,
      status: row.status,
      createdAt: row.created_at,
    }));
  }
}

function mapSchool(row: SchoolRow): SchoolProfile {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name ?? "",
    adminName: row.admin_name ?? "",
    phone: row.phone ?? "",
    email: row.email ?? "",
    address: row.address ?? "",
    motto: row.motto ?? "",
    term: row.term,
    academicYear: row.academic_year,
    feedingFee: Number(row.feeding_fee) || 0,
    classFees: asFeeMap(row.class_fees),
    tplPayment: row.tpl_payment?.trim() ? row.tpl_payment : DEFAULT_TPL_PAYMENT,
    tplReminder: row.tpl_reminder?.trim() ? row.tpl_reminder : DEFAULT_TPL_REMINDER,
    momoNumber: row.momo_number ?? "",
    momoMerchantName: row.momo_merchant_name ?? "",
  };
}

function schoolToRow(school: SchoolProfile) {
  return {
    name: school.name.trim(),
    admin_name: school.adminName.trim(),
    phone: school.phone.trim(),
    email: school.email.trim(),
    address: school.address.trim(),
    motto: school.motto.trim(),
    term: school.term.trim(),
    academic_year: school.academicYear.trim(),
    feeding_fee: school.feedingFee,
    class_fees: school.classFees,
    tpl_payment: school.tplPayment,
    tpl_reminder: school.tplReminder,
    momo_number: school.momoNumber.trim(),
    momo_merchant_name: school.momoMerchantName.trim(),
  };
}

function mapStudent(row: StudentRow): StudentRecord {
  return {
    id: row.id,
    schoolId: row.school_id,
    firstName: row.first_name,
    lastName: row.last_name,
    className: row.class_name,
    gender: row.gender ?? "",
    parentName: row.parent_name,
    parentPhone: row.parent_phone,
    parentEmail: row.parent_email ?? "",
    termFee: Number(row.term_fee) || 0,
    archivedAt: row.archived_at ?? null,
    portalPayRef: row.portal_pay_ref ?? "",
  };
}

function mapPayment(row: PaymentRow): PaymentRecord {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    className: row.class_name,
    amount: Number(row.amount) || 0,
    method: row.method,
    paidOn: row.paid_on,
    txnId: row.txn_id,
    notes: row.notes ?? "",
    createdAt: row.created_at,
    term: row.term ?? "",
    academicYear: row.academic_year ?? "",
    status: row.status === "void" ? "void" : "recorded",
    voidReason: row.void_reason ?? "",
    voidedAt: row.voided_at ?? null,
    voidedBy: row.voided_by ?? null,
    recordedBy: row.user_id ?? null,
  };
}

function studentDeleteError(message: string): string {
  if (/payment history|foreign key|violates|restrict|23503/i.test(message)) {
    return "This student has payment history. Archive them instead of deleting. Their payments stay in the term totals.";
  }
  return message;
}

function paymentWriteError(message: string): string {
  if (/duplicate|unique|payments_txn_unique|23505/i.test(message)) {
    return "That transaction ID has already been used.";
  }
  return message;
}

function mapImport(row: ImportRow): StatementImportRecord {
  return {
    id: row.id,
    fileName: row.file_name,
    provider: row.provider,
    rowCount: row.row_count,
    matchedCount: row.matched_count,
    postedCount: row.posted_count,
    skippedCount: row.skipped_count,
    alreadyRecordedCount: row.already_recorded_count,
    createdAt: row.created_at,
  };
}

function asFeeMap(value: unknown): Record<string, number> {
  const source = typeof value === "string" ? safeParse(value) : value;
  if (!source || typeof source !== "object") return defaultClassFees();
  const fees: Record<string, number> = {};
  for (const [key, fee] of Object.entries(source as Record<string, unknown>)) {
    const amount = Number(fee);
    if (Number.isFinite(amount)) fees[key] = amount;
  }
  return Object.keys(fees).length ? fees : defaultClassFees();
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
