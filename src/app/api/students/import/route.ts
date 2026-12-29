import { NextResponse } from "next/server";
import { requireWriter } from "@/lib/staff/membership";
import { STUDENT_IMPORT_MAX_ROWS, sanitizeImportFileName } from "@/lib/students/limits";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type ImportRow = {
  firstName?: string;
  lastName?: string;
  className?: string;
  gender?: string;
  parentName?: string;
  parentPhone?: string;
  parentEmail?: string;
  termFee?: number | null;
  skip?: boolean;
};

export async function POST(request: Request) {
  let supabase;
  try {
    supabase = await createClient();
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Supabase is not configured." }, { status: 503 });
  }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  try {
    await requireWriter(supabase, auth.user.id);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "You cannot import students." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const fileName = sanitizeImportFileName(String(body?.fileName ?? "students.csv"));
  const rows = Array.isArray(body?.rows) ? (body.rows as ImportRow[]) : [];
  if (!rows.length) return NextResponse.json({ error: "Preview the file before importing." }, { status: 400 });
  if (rows.length > STUDENT_IMPORT_MAX_ROWS) {
    return NextResponse.json({ error: `Import at most ${STUDENT_IMPORT_MAX_ROWS} students at a time.` }, { status: 400 });
  }

  const payload = rows.map((row) => ({
    firstName: String(row.firstName ?? ""),
    lastName: String(row.lastName ?? ""),
    className: String(row.className ?? ""),
    gender: String(row.gender ?? ""),
    parentName: String(row.parentName ?? ""),
    parentPhone: String(row.parentPhone ?? ""),
    parentEmail: String(row.parentEmail ?? ""),
    termFee: row.termFee ?? null,
    skip: Boolean(row.skip),
  }));

  const result = await supabase.rpc("import_students", { p_file_name: fileName, p_rows: payload });
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 400 });
  return NextResponse.json(result.data ?? { createdCount: 0 });
}
