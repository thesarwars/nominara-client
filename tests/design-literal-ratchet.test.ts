// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * STORY-087 scenario 2 / Tokens AC2, closed by STORY-087b: a hardcoded spacing value or font size anywhere in components/ or app/ fails.
 *
 * This is a hard rule, not a ratchet. There is no baseline file and no refresh command: the default for a literal is FAIL, and the
 * only exceptions are the OFF_SCALE entries below, each named by file and exact text with a reason and an expiry. Fix a failure by using
 * a type step (text-3xs, text-2xs, text-xs, text-ui, text-sm...), a spacing step (px-4, min-w-50), or a layout token declared in
 * app/globals.css (max-w-page, max-w-tool, tracking-code, the `shell:` breakpoint). Never add an entry to make a screen pass.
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

/**
 * The font sizes that have no exact step on the type scale. They are NOT rounded (that would move pixels) and no step is invented
 * for them. EXPIRY: each entry goes when the owner answers the open question (plans-7day/decisions-2026-10-27.md, STORY-087b
 * off-scale font sizes: map to which step, or add which token). Until then they are the only literals allowed.
 */
export const OFF_SCALE: readonly { file: string; literal: string; count: number; reason: string }[] = [
  { file: "components/command-center/HealthStrip.tsx", literal: "text-[15px]", count: 1, reason: "health-strip figure; between text-sm (14) and text-base (16)" },
  { file: "components/ui/Drawer.tsx", literal: "text-[15px]", count: 1, reason: "drawer title; between text-sm and text-base" },
  { file: "components/ui/Overlay.tsx", literal: "text-[15px]", count: 1, reason: "modal title; between text-sm and text-base" },
  { file: "components/portal/PortalFrame.tsx", literal: "text-[15px]", count: 1, reason: "portal agency wordmark; between text-sm and text-base" },
  { file: "components/portal/PortalFrame.tsx", literal: "text-[26px]", count: 3, reason: "portal headline figures; between text-2xl (24) and text-3xl (30)" },
  { file: "components/portal/Portal.tsx", literal: "text-[15px]", count: 1, reason: "expired-link message; between text-sm and text-base" },
  { file: "components/portal/Portal.tsx", literal: "text-[17px]", count: 1, reason: "portal heading; between text-base (16) and text-lg (18)" },
  { file: "components/shell/BrandMark.tsx", literal: "text-[15px]", count: 1, reason: "product wordmark; between text-sm and text-base" },
  { file: "components/geo/GeoSection.tsx", literal: "text-[15px]", count: 2, reason: "promoted and detail headlines; between text-sm and text-base" },
  { file: "components/settings/SettingsShell.tsx", literal: "text-[17px]", count: 1, reason: "settings page heading; between text-base and text-lg" },
  { file: "components/prompts/MatrixCell.tsx", literal: "text-[9px]", count: 1, reason: "rank glyph inside a 16px badge; below text-3xs (10)" },
];

/** The literals that remain after the OFF_SCALE allowance, plus any allowance that no longer matches the source (a stale entry is a failure too). */
export function violations(sources: Record<string, string>, allow: typeof OFF_SCALE = OFF_SCALE): string[] {
  const out: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    const found = new Map<string, number>();
    for (const l of literalsIn(source)) found.set(l, (found.get(l) ?? 0) + 1);
    for (const [literal, n] of found) {
      const allowed = allow.find((a) => a.file === file && a.literal === literal)?.count ?? 0;
      if (n > allowed) out.push(`${file}: ${literal} x${n}${allowed ? ` (allowed ${allowed})` : ""}`);
    }
  }
  for (const a of allow) {
    const have = literalsIn(sources[a.file] ?? "").filter((l) => l === a.literal).length;
    if (have < a.count) out.push(`${a.file}: OFF_SCALE entry ${a.literal} x${a.count} is stale (source has ${have}); remove or lower it`);
  }
  return out;
}

const sources = Object.fromEntries([...files("components"), ...files("app")].map((f) => [f, readFileSync(join(ROOT, f), "utf8")] as const));

describe("STORY-087b Tokens AC2: no hardcoded spacing or font size (hard rule, no baseline)", () => {
  it("STORY-087b Tokens AC2: components/ and app/ hold no arbitrary spacing or font-size literal beyond the listed off-scale font sizes", () => {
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

  it("STORY-087b Tokens AC2 (control): a new literal fails by default, a listed one passes only up to its count, and a stale entry fails", () => {
    const allow = [{ file: "a.tsx", literal: "text-[15px]", count: 1, reason: "r" }];
    expect(violations({ "a.tsx": '<p className="text-[15px]" />' }, allow)).toEqual([]);
    expect(violations({ "a.tsx": '<p className="text-[15px] text-[15px]" />' }, allow)).toHaveLength(1);
    expect(violations({ "a.tsx": '<p className="text-[16px]" />' }, allow)).toHaveLength(2); // the new literal, and the now-stale entry
    expect(violations({ "b.tsx": '<p className="text-[15px]" />' }, allow)).toHaveLength(2); // the same literal in another file is not covered
    expect(violations({ "a.tsx": "<p />" }, allow)).toHaveLength(1); // stale
  });

  it("STORY-087b Tokens AC2: every off-scale allowance names a reason, and none is a size that has an exact step", () => {
    const exact = new Set(["text-[10px]", "text-[11px]", "text-[12px]", "text-[13px]", "text-[14px]", "text-[16px]", "text-[18px]", "text-[20px]"]);
    for (const a of OFF_SCALE) {
      expect(a.reason.length).toBeGreaterThan(10);
      expect(exact.has(a.literal)).toBe(false);
    }
  });
});
