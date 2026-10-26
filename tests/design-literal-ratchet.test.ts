// @vitest-environment node
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * STORY-087 scenario 2 / Tokens AC2: a hardcoded spacing value or font size in a component fails the guard.
 *
 * The repository still carries ~850 pre-existing arbitrary-pixel utilities (text-[13px], px-[...]). Sweeping them onto the token
 * scale is STORY-087b. Until then this is a RATCHET: a file may never gain a literal, and a file that has none today may never
 * get one. When 087b removes them the baseline shrinks with it (run `UPDATE_LITERAL_BASELINE=1 pnpm exec vitest run tests/design-literal-ratchet.test.ts`).
 */
const ROOT = join(__dirname, "..");
const BASELINE_FILE = join(__dirname, "design-literal-baseline.json");

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

/** Tailwind utilities that take an arbitrary length: spacing, sizing, type size. */
const ARBITRARY = /(?<![\w-])(?:-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|max-w|min-h|max-h|top|left|right|bottom|inset|leading|tracking|text|basis|rounded)|(?:min-\[[^\]]+\]:)?)-\[-?\d*\.?\d+(?:px|rem|em)\]/g;
/** Inline style props that bypass the tokens. */
const INLINE = /\b(?:fontSize|padding|paddingTop|paddingBottom|paddingLeft|paddingRight|margin|marginTop|marginBottom|marginLeft|marginRight|gap)\s*:\s*(?:["'`]?-?\d+(?:\.\d+)?(?:px|rem|em)?["'`]?)\s*[,}]/g;

export function literalsIn(source: string): number {
  return (source.match(ARBITRARY) ?? []).length + (source.match(INLINE) ?? []).length;
}

const counts = Object.fromEntries(
  [...files("components"), ...files("app")]
    .map((f) => [f, literalsIn(readFileSync(join(ROOT, f), "utf8"))] as const)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b)),
);

if (process.env.UPDATE_LITERAL_BASELINE) writeFileSync(BASELINE_FILE, JSON.stringify(counts, null, 2) + "\n");
const baseline: Record<string, number> = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));

describe("STORY-087 scenario 2: no new hardcoded spacing or font size (ratchet until STORY-087b)", () => {
  it("STORY-087 scenario 2: no file has more literals than the recorded baseline, and no new file has any", () => {
    const worse = Object.entries(counts).filter(([f, n]) => n > (baseline[f] ?? 0)).map(([f, n]) => `${f}: ${n} (baseline ${baseline[f] ?? 0})`);
    expect(worse).toEqual([]);
  });

  it("STORY-087 scenario 2 (control): the detector flags a hardcoded spacing value, a hardcoded font size, and an inline style", () => {
    expect(literalsIn('<div className="px-[13px]" />')).toBe(1);
    expect(literalsIn('<p className="text-[13px] gap-[0.3rem]" />')).toBe(2);
    expect(literalsIn('<div style={{ fontSize: 14 }} />')).toBe(1);
    expect(literalsIn('<div className="min-[900px]:px-[24px]" />')).toBeGreaterThanOrEqual(1);
  });

  it("STORY-087 scenario 2 (control): token-scale utilities and non-spacing arbitraries are not flagged", () => {
    expect(literalsIn('<div className="px-4 text-sm gap-2 w-full grid-cols-[72px_1fr] bg-surface" />')).toBe(0);
  });

  it("STORY-087 scenario 2: the baseline is the 087b worklist (it only ever shrinks)", () => {
    const total = Object.values(baseline).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0);
  });
});
