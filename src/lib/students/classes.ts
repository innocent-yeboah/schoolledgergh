import { CLASSES } from "@/lib/domain";

export type AppClass = (typeof CLASSES)[number];

const ALIASES: Record<string, AppClass> = {
  creche: "Creche",
  "creche 1": "Creche",
  "creche 2": "Creche",
  crèche: "Creche",
  nursery: "Nursery",
  "nursery 1": "Nursery",
  "nursery 2": "Nursery",
  n1: "Nursery",
  n2: "Nursery",
  ns1: "Nursery",
  ns2: "Nursery",
  "kg 1": "KG 1",
  kg1: "KG 1",
  "k g 1": "KG 1",
  "kindergarten 1": "KG 1",
  "kg i": "KG 1",
  "kg 2": "KG 2",
  kg2: "KG 2",
  "k g 2": "KG 2",
  "kindergarten 2": "KG 2",
  "kg ii": "KG 2",
};

for (let n = 1; n <= 9; n += 1) {
  const basic = `Basic ${n}` as AppClass;
  ALIASES[`basic ${n}`] = basic;
  ALIASES[`basic${n}`] = basic;
  ALIASES[`b${n}`] = basic;
  ALIASES[`class ${n}`] = basic;
  ALIASES[`grade ${n}`] = basic;
  ALIASES[`primary ${n}`] = n <= 6 ? (`Basic ${n}` as AppClass) : (`Basic ${n}` as AppClass);
  ALIASES[`p${n}`] = basic;
  ALIASES[`pr ${n}`] = basic;
  ALIASES[`pry ${n}`] = basic;
}

ALIASES["jhs 1"] = "Basic 7";
ALIASES.jhs1 = "Basic 7";
ALIASES["jss 1"] = "Basic 7";
ALIASES.jss1 = "Basic 7";
ALIASES["junior high 1"] = "Basic 7";
ALIASES["junior secondary 1"] = "Basic 7";
ALIASES["jhs 2"] = "Basic 8";
ALIASES.jhs2 = "Basic 8";
ALIASES["jss 2"] = "Basic 8";
ALIASES.jss2 = "Basic 8";
ALIASES["junior high 2"] = "Basic 8";
ALIASES["junior secondary 2"] = "Basic 8";
ALIASES["jhs 3"] = "Basic 9";
ALIASES.jhs3 = "Basic 9";
ALIASES["jss 3"] = "Basic 9";
ALIASES.jss3 = "Basic 9";
ALIASES["junior high 3"] = "Basic 9";
ALIASES["junior secondary 3"] = "Basic 9";

export function normalizeClassKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_./\\-]+/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function mapClassName(value: string, overrides: Record<string, AppClass> = {}): AppClass | null {
  const raw = value.trim();
  if (!raw) return null;
  if ((CLASSES as readonly string[]).includes(raw)) return raw as AppClass;
  const key = normalizeClassKey(raw);
  if (overrides[key]) return overrides[key];
  if (overrides[raw]) return overrides[raw];
  return ALIASES[key] ?? null;
}

export function unmatchedClassNames(values: string[], overrides: Record<string, AppClass> = {}): string[] {
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    if (!mapClassName(trimmed, overrides)) missing.push(trimmed);
  }
  return missing;
}
