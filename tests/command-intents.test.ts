// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMMAND_INTENTS } from "@/lib/command/intents";
import { LOCAL_RULES } from "@/lib/command/grammar";

const ROOT = join(__dirname, "..");
function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(p)) out.push(p);
  }
  return out;
}
const SOURCES = [...files("app"), ...files("components"), ...files("lib")];
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
/** True when the source spells out several intents together: in one array literal or one union type. That is an enumeration, however it is named. */
function enumeratesIntents(src: string): boolean {
  const names = [...COMMAND_INTENTS];
  const inBrackets = (src.match(/\[[^\]]*\]/g) ?? []).some((b) => names.filter((n) => b.includes(`"${n}"`)).length >= 4);
  const inUnion = (src.match(/(?:"[a-z_]+"\s*\|\s*){3,}"[a-z_]+"/g) ?? []).some((u) => names.filter((n) => u.includes(`"${n}"`)).length >= 4);
  return inBrackets || inUnion;
}

describe("STORY-085 scenario 7 · the fourteen intents are enumerated in exactly one place", () => {
  it("STORY-085 scenario 7: lib/command/intents.ts is the only source that names the full set", () => {
    expect(SOURCES.filter((f) => enumeratesIntents(read(f)))).toEqual(["lib/command/intents.ts"]);
  });

  it("STORY-085 scenario 7 (control): the detector flags a second list and a union, and passes a lone comparison", () => {
    expect(enumeratesIntents('const X = ["filter_find", "compare", "navigate", "run_deep_scan"];')).toBe(true);
    expect(enumeratesIntents('type T = "filter_find" | "compare" | "navigate" | "run_deep_scan";')).toBe(true);
    expect(enumeratesIntents('if (intent === "run_deep_scan") return [1, 2];')).toBe(false);
  });

  it("STORY-085 scenario 7: no source restates how many intents there are", () => {
    const restated = SOURCES.filter((f) => /\b(fourteen|14)\s+(canonical\s+)?intents?\b/i.test(read(f)) || /intents?\W{0,3}(length|count)\s*(===?|<=?|>=?)\s*14/.test(read(f)));
    expect(restated).toEqual([]);
  });

  it("STORY-085 scenario 7: the local grammar is keyed by the one list: one rule set per intent, none extra", () => {
    expect(Object.keys(LOCAL_RULES).sort()).toEqual([...COMMAND_INTENTS].sort());
  });

  it("STORY-085 scenario 7: the list holds no duplicate and never names an open-ended 'unresolved' action", () => {
    expect(new Set(COMMAND_INTENTS).size).toBe(COMMAND_INTENTS.length);
    expect(COMMAND_INTENTS as readonly string[]).not.toContain("unresolved");
  });
});
