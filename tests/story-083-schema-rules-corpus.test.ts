import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { check } from "@/lib/tools/schema";

/**
 * STORY-083 AC5 (decision 85c): the browser's rule copy must not drift from the engine's. Every case in the engine's corpus (a JSON-LD paste and the
 * `{rule_code, severity}` findings the engine raises for it) is run through `check()` and the SET of findings must be identical.
 * Source and SHA of the corpus: tests/fixtures/schema-rules-corpus.SOURCE.md.
 */
const RAW = readFileSync(join(process.cwd(), "tests/fixtures/schema-rules-corpus.json"), "utf8");
const corpus = JSON.parse(RAW) as { version: number; compared: string[]; cases: { id: string; paste: string; findings: { rule_code: string; severity: string }[] }[] };
const keyed = (f: { rule_code: string; severity: string }[]) => [...new Set(f.map((x) => `${x.rule_code}:${x.severity}`))].sort();

describe("STORY-083 AC5: the browser's structured-data rules match the engine's, case by case", () => {
  it("the copied corpus is the one the SOURCE note names (a hand edit fails here)", () => {
    const note = readFileSync(join(process.cwd(), "tests/fixtures/schema-rules-corpus.SOURCE.md"), "utf8");
    expect(note).toContain(createHash("sha256").update(RAW).digest("hex"));
    expect(corpus.compared).toEqual(["rule_code", "severity"]);
    expect(corpus.cases.length).toBe(20);
  });
  for (const c of corpus.cases) {
    it(`STORY-083 AC5: ${c.id}`, () => {
      expect(keyed(check(c.paste))).toEqual(keyed(c.findings));
    });
  }
});
