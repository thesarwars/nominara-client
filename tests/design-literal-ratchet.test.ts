// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * STORY-087 scenario 2 / Tokens AC2, closed by STORY-087b: a hardcoded spacing value or font size anywhere in components/ or app/ fails.
 *
 * This is a hard rule, not a ratchet. There is no baseline file and no refresh command: the default for a literal is FAIL, and there
 * is no allow-list. Fix a failure by using
 * a type step (text-3xs, text-2xs, text-xs, text-ui, text-sm, text-title, text-heading, text-figure...), a spacing step (px-4, min-w-50), or a layout token declared in
 * app/globals.css (max-w-page, max-w-tool, tracking-code, the `shell:` breakpoint). Never loosen the guard to make a screen pass.
 */
const ROOT = join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

/** Tailwind utilities that take an arbitrary length: spacing, sizing, type size, and an arbitrary breakpoint variant. */
const ARBITRARY = /(?<![\w-])(?:-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|max-w|min-h|max-h|top|left|right|bottom|inset|leading|tracking|text|basis|rounded)-\[-?\d*\.?\d+(?:px|rem|em)\]|(?:min|max)-\[-?\d*\.?\d+(?:px|rem|em)\]:)/g;
/** Inline style props that bypass the tokens. */
const INLINE = /\b(?:fontSize|padding|paddingTop|paddingBottom|paddingLeft|paddingRight|margin|marginTop|marginBottom|marginLeft|marginRight|gap)\s*:\s*(?:["'`]?-?\d+(?:\.\d+)?(?:px|rem|em)?["'`]?)\s*[,}]/g;

/** Every literal in a source, as the exact matched text. */
export function literalsIn(source: string): string[] {
  return [...(source.match(ARBITRARY) ?? []), ...(source.match(INLINE) ?? [])];
}

/** Every literal found in the given sources, as `file: literal xN`. The default is FAIL: there is no allow-list. */
export function violations(sources: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    const found = new Map<string, number>();
    for (const l of literalsIn(source)) found.set(l, (found.get(l) ?? 0) + 1);
    for (const [literal, n] of found) out.push(`${file}: ${literal} x${n}`);
  }
  return out;
}

const sources = Object.fromEntries([...files("components"), ...files("app")].map((f) => [f, readFileSync(join(ROOT, f), "utf8")] as const));

describe("STORY-087b Tokens AC2: no hardcoded spacing or font size (hard rule, no baseline)", () => {
  it("STORY-087b Tokens AC2: components/ and app/ hold no arbitrary spacing or font-size literal", () => {
    expect(violations(sources)).toEqual([]);
  });

  it("STORY-087b Tokens AC2 (control): the detector flags a hardcoded spacing value, a font size, an inline style and an arbitrary breakpoint", () => {
    expect(literalsIn('<div className="px-[13px]" />')).toEqual(["px-[13px]"]);
    expect(literalsIn('<p className="text-[13px] gap-[0.3rem]" />')).toHaveLength(2);
    expect(literalsIn("<div style={{ fontSize: 14 }} />")).toHaveLength(1);
    expect(literalsIn('<div className="max-w-[1600px] min-w-[200px] h-[300px]" />')).toHaveLength(3);
    expect(literalsIn('<div className="min-[900px]:hidden" />')).toEqual(["min-[900px]:"]);
  });

  it("STORY-087b Tokens AC2 (control): token-scale utilities and non-spacing arbitraries are not flagged", () => {
    expect(literalsIn('<div className="px-4 text-sm text-ui max-w-page min-w-50 shell:hidden tracking-code gap-2 w-full grid-cols-[72px_1fr] bg-surface" />')).toEqual([]);
  });

  it("STORY-087b Tokens AC2 (control): any literal fails by default, including the former off-scale sizes", () => {
    expect(violations({ "a.tsx": '<p className="text-[15px]" />' })).toEqual(["a.tsx: text-[15px] x1"]);
    expect(violations({ "a.tsx": '<p className="text-[9px] text-[26px] text-[17px]" />' })).toHaveLength(3);
    expect(violations({ "a.tsx": '<p className="text-title text-heading text-figure text-3xs" />' })).toEqual([]);
  });
});
