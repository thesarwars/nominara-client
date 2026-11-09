import { describe, expect, it } from "vitest";
import { resolveLocal } from "@/lib/command/grammar";
import { buildIndex } from "@/lib/command/entity-index";
import { CORPUS, CORPUS_ENTITIES, CORPUS_PROJECTS } from "./fixtures/command-corpus";

// STORY-085 scenario 5 / AC4 · FR-NL-01: the local resolution rate over the seeded 200-query corpus is a build gate at 85%.
const TARGET = 0.85;
const index = buildIndex({ entities: CORPUS_ENTITIES, limit_per_kind: 200, truncated: { project: false, competitor: false, prompt: false, tool_run: false } });
const ctx = { projects: [...CORPUS_PROJECTS], index, zeroProjectTier: false, canCreateProject: { ok: true }, deepScanPrice: 500 };

describe("STORY-085 scenario 5 · the local resolution rate is measured against the seeded corpus", () => {
  it("STORY-085 scenario 5: the corpus holds exactly 200 queries", () => {
    expect(CORPUS).toHaveLength(200);
  });

  it("STORY-085 scenario 5: at least 85% of the corpus resolves locally (the build fails below the target)", () => {
    const local = CORPUS.filter((c) => resolveLocal(c.q, ctx).resolved).length;
    const rate = local / CORPUS.length;
    expect(rate, `local resolution rate ${(rate * 100).toFixed(1)}%`).toBeGreaterThanOrEqual(TARGET);
  });

  it("STORY-085 scenario 5: every query expected to resolve locally does, with the intent a person meant", () => {
    const wrong = CORPUS.filter((c) => c.expect === "local").flatMap((c) => {
      const r = resolveLocal(c.q, ctx);
      return r.resolved && r.actions.some((a) => a.intent === c.intent) ? [] : [`${c.q} -> ${r.actions.map((a) => a.intent).join(",") || "unresolved"} (wanted ${c.intent})`];
    });
    expect(wrong).toEqual([]);
  });

  it("STORY-085 scenario 5/8: free-form questions stay unresolved, never a guessed action", () => {
    const guessed = CORPUS.filter((c) => c.expect === "server" && resolveLocal(c.q, ctx).resolved).map((c) => c.q);
    expect(guessed).toEqual([]);
  });
});
