import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createDemoSnapshot } from "@/lib/demo/store";
import { toGhInternational, toGhLocal } from "@/lib/phone";
import { mapClassName } from "@/lib/students/classes";
import { detectStudentMapping, mappingIsComplete } from "@/lib/students/columns";
import { parseStudentCsv } from "@/lib/students/parse";
import { xmlText } from "@/lib/students/xlsx";
import { previewStudentImport, studentMatchKey } from "@/lib/students/preview";
import { canWriteLedger } from "@/lib/staff/roles";
import { inviteOutcome, parseInviteRequest as parseInvite } from "@/lib/staff/invite-flow";

const fixture = readFileSync(new URL("./fixtures/students/ghana-roll.csv", import.meta.url), "utf8");

describe("Ghana student import parsing", () => {
  it("maps realistic class aliases used on Ghanaian rolls", () => {
    expect(mapClassName("Basic 4")).toBe("Basic 4");
    expect(mapClassName("P4")).toBe("Basic 4");
    expect(mapClassName("Primary 4")).toBe("Basic 4");
    expect(mapClassName("JHS 1")).toBe("Basic 7");
    expect(mapClassName("KG 2")).toBe("KG 2");
    expect(mapClassName("Nursery 1")).toBe("Nursery");
    expect(mapClassName("Creche")).toBe("Creche");
    expect(mapClassName("JHS 3")).toBe("Basic 9");
    expect(mapClassName("Form 12")).toBeNull();
  });

  it("normalises Ghanaian phone formats", () => {
    expect(toGhInternational("0244001100")).toBe("233244001100");
    expect(toGhInternational("+233244001122")).toBe("233244001122");
    expect(toGhInternational("233555003300")).toBe("233555003300");
    expect(toGhInternational("0277 004 400")).toBe("233277004400");
    expect(toGhLocal("+233 24 400 1122")).toBe("0244001122");
    expect(toGhInternational("12345")).toBeNull();
  });

  it("detects columns on a realistic Ghana roll and flags row problems", () => {
    const parsed = parseStudentCsv(fixture);
    expect(mappingIsComplete(parsed.mapping)).toBe(true);
    expect(detectStudentMapping(["Pupil", "Grade", "Guardian", "Mobile"])).toMatchObject({
      fullName: 0,
      className: 1,
      parentName: 2,
      parentPhone: 3,
    });

    const snapshot = createDemoSnapshot(new Date("2026-12-29T12:00:00Z"));
    const preview = previewStudentImport(parsed, snapshot.school!, snapshot.students);
    const ama = preview.rows.find((row) => row.firstName.includes("Ama") && row.lastName === "Owusu");
    expect(ama?.mappedClass).toBe("Basic 4");
    expect(ama?.parentPhone).toBe("0244001100");

    const formula = preview.rows.find((row) => row.rowNumber === 11);
    expect(formula?.firstName.startsWith("=")).toBe(false);

    const missingPhone = preview.rows.find((row) => row.lastName === "Phone" || row.firstName === "Missing");
    expect(missingPhone?.issues).toContain("bad_phone");

    const duplicate = preview.rows.filter((row) => row.issues.includes("duplicate_file") || row.issues.includes("duplicate_roll"));
    expect(duplicate.length).toBeGreaterThan(0);

    const existingKey = studentMatchKey("Kojo", "Mensah", "Basic 4", "0244001100");
    expect(existingKey).toBe("kojo|mensah|Basic 4|0244001100");
  });

  it("decodes Excel XML text without leaving tags or double-unescaping", () => {
    expect(xmlText("Ama &amp; Kofi")).toBe("Ama & Kofi");
    expect(xmlText("&amp;lt;script&amp;gt;")).toBe("&lt;script&gt;");
    expect(xmlText("<<script>script>alert(1)</script>")).not.toMatch(/script/i);
    expect(xmlText("&lt;script&gt;alert(1)&lt;/script&gt;")).not.toMatch(/[<>]/);
  });

  it("lets a bursar remap unknown headings", () => {
    const parsed = parseStudentCsv("Pupil,Grade,Guardian,Mobile\nEfua Addo,P6,Kojo Addo,0266007788\n");
    expect(parsed.mappingComplete).toBe(true);
    const remapped = parseStudentCsv("ColA,ColB,ColC,ColD\nEfua Addo,P6,Kojo Addo,0266007788\n", {
      fullName: 0,
      className: 1,
      parentName: 2,
      parentPhone: 3,
    });
    expect(remapped.mappingComplete).toBe(true);
    const snapshot = createDemoSnapshot();
    const preview = previewStudentImport(remapped, snapshot.school!, []);
    expect(preview.rows[0].mappedClass).toBe("Basic 6");
    expect(preview.rows[0].skip).toBe(false);
  });
});

describe("staff roles and invites", () => {
  it("keeps viewers read-only and owners in charge of staff", () => {
    expect(canWriteLedger("owner")).toBe(true);
    expect(canWriteLedger("bursar")).toBe(true);
    expect(canWriteLedger("viewer")).toBe(false);
  });

  it("accepts a bursar invite and rejects a bad email", () => {
    expect(parseInvite({ email: " Bursar@School.edu.gh ", role: "bursar", fullName: "Akosua" })).toEqual({
      email: "bursar@school.edu.gh",
      role: "bursar",
      fullName: "Akosua",
    });
    expect(() => parseInvite({ email: "not-an-email", role: "bursar" })).toThrow(/valid staff email/);
    expect(() => parseInvite({ email: "a@b.cd", role: "owner" })).toThrow(/Bursar or Viewer/);
    expect(inviteOutcome({ emailed: false, fallbackLink: "https://example.test/invite", alreadyRegistered: false }).fallbackLink).toContain("invite");
  });
});
