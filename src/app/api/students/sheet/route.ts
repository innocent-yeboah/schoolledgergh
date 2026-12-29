import { NextResponse } from "next/server";
import { parseStudentCsv } from "@/lib/students/parse";
import { looksLikeXlsx, parseXlsx } from "@/lib/students/xlsx";
import { assertStudentImportFile } from "@/lib/students/limits";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  } catch {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a student list file." }, { status: 400 });

  try {
    assertStudentImportFile(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (looksLikeXlsx(file.name, bytes)) {
      const table = parseXlsx(Buffer.from(bytes));
      return NextResponse.json({ table });
    }
    const text = new TextDecoder("utf-8").decode(bytes);
    const parsed = parseStudentCsv(text);
    return NextResponse.json({ table: [parsed.headers, ...parsed.rows], text });
  } catch (caught) {
    return NextResponse.json({ error: caught instanceof Error ? caught.message : "The file could not be read." }, { status: 400 });
  }
}
