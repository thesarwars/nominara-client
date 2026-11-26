// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CVD_KINDS, contrast, deltaE, greyLightness, hexToRgb, rootTokens, simulate } from "./helpers/color";

const ROOT = join(__dirname, "..");
const css = readFileSync(join(ROOT, "app/globals.css"), "utf8");
const tok = rootTokens(css);
const rgb = (name: string) => hexToRgb(tok[name]!);
const ratio = (fg: string, bg: string) => contrast(rgb(fg), rgb(bg));

describe("STORY-087 scenario 3 / Tokens AC3: the palette is at the documented contrast", () => {
  it.each([
    ["positive", "--n-positive", "--n-positive-bg"],
    ["neutral", "--n-neutral", "--n-neutral-bg"],
    ["negative", "--n-negative", "--n-negative-bg"],
    ["ok", "--n-ok", "--n-ok-bg"],
    ["warn", "--n-warn", "--n-warn-bg"],
    ["critical", "--n-critical", "--n-critical-bg"],
    ["info", "--n-info", "--n-info-bg"],
  ])("STORY-087 scenario 3: %s text on its tint is at least 4.5:1", (_n, fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("STORY-087 scenario 3: the sentiment values are the documented ones (ui-ux §6; navy-coral, decision 113d)", () => {
    expect([tok["--n-positive"], tok["--n-positive-bg"], tok["--n-neutral"], tok["--n-neutral-bg"], tok["--n-negative"], tok["--n-negative-bg"]]).toEqual([
      "#3d7164", "#e0ece9", "#34465e", "#eaeeee", "#c43120", "#fee5e2",
    ]);
  });

  it.each(["--n-surface", "--n-canvas", "--n-surface-2"])("NFR-UI-01: body-secondary text (fg-2) and muted text read at 4.5:1 on %s", (bg) => {
    expect(ratio("--n-fg-2", bg)).toBeGreaterThanOrEqual(4.5);
    expect(ratio("--n-fg", bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["--n-surface", "--n-canvas"])("NFR-UI-01: muted text reads at 4.5:1 on %s", (bg) => {
    expect(ratio("--n-muted", bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["--n-sidebar", "--n-sidebar-raised", "--n-sidebar-hover", "--n-sidebar-active"])("NFR-UI-01: sidebar text and muted text read at 4.5:1 on %s (navy shell, decision 113e)", (bg) => {
    expect(ratio("--n-sidebar-fg", bg)).toBeGreaterThanOrEqual(4.5);
    expect(ratio("--n-sidebar-muted", bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("NFR-UI-01: the primary action label is at least 4.5:1 on the primary fill", () => {
    expect(ratio("--n-on-primary", "--n-primary")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("STORY-087 scenario 3 / Baseline AC2: every text token the app uses reads at 4.5:1 where it is used", () => {
  const surfaces = ["--n-surface", "--n-canvas"];
  const cases: [string, string][] = [];
  for (const fg of ["--n-primary-ink", "--n-accent", "--n-ok", "--n-warn", "--n-critical", "--n-info", "--n-positive", "--n-negative", "--n-neutral"]) for (const bg of surfaces) cases.push([fg, bg]);
  for (const fg of ["--n-primary-ink", "--n-accent"]) cases.push([fg, fg === "--n-primary-ink" ? "--n-primary-soft" : "--n-accent-soft"]);
  it.each(cases)("NFR-UI-01: %s text on %s is at least 4.5:1", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("NFR-UI-01: the primary fill is at least 3:1 against the surface it sits on (a UI component, not text)", () => {
    expect(ratio("--n-primary", "--n-surface")).toBeGreaterThanOrEqual(3);
    expect(ratio("--n-primary", "--n-canvas")).toBeGreaterThanOrEqual(3);
  });
});

/** Owner decision 106b: three global tokens failed WCAG AA and were darkened (hue kept). Each asserts the real threshold. */
describe("STORY-087 Baseline AC2: muted, subtle and the field border meet WCAG AA", () => {
  it.each(["--n-surface", "--n-canvas", "--n-surface-2"])("NFR-UI-01: muted text is at least 4.5:1 on %s", (bg) => {
    expect(ratio("--n-muted", bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["--n-surface", "--n-canvas", "--n-surface-2"])("NFR-UI-01: subtle text (waiting cell, notification times, placeholders) is at least 4.5:1 on %s", (bg) => {
    expect(ratio("--n-subtle", bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["--n-surface", "--n-canvas"])("NFR-UI-01 / WCAG 1.4.11: the field border (--n-line-input) is at least 3:1 on %s", (bg) => {
    expect(ratio("--n-line-input", bg)).toBeGreaterThanOrEqual(3);
  });
  it("NFR-UI-01: inputCls uses the field-border token, and the decorative divider token (--n-line) is unchanged", () => {
    expect(readFileSync(join(ROOT, "components/onboarding/Frame.tsx"), "utf8")).toMatch(/inputCls =\s*"[^"]*border-line-input/);
    expect(tok["--n-line"]).toBe("#e2e8e7"); // navy-coral, decision 113d
  });
});

describe("STORY-087 scenario 15 / Charts AC3: the categorical ramp", () => {
  const slots = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `--n-ramp-${i}`);
  const pairs = slots.flatMap((a, i) => slots.slice(i + 1).map((b) => [a, b] as const));

  it("STORY-087 scenario 15: there are exactly eight slots", () => {
    expect(Object.keys(tok).filter((k) => k.startsWith("--n-ramp-"))).toEqual(slots);
  });
  it("STORY-087 scenario 15: every series stroke is at least 3:1 against the chart surface (NFR-UI-01)", () => {
    for (const s of slots) expect({ s, r: ratio(s, "--n-surface") >= 3 }).toEqual({ s, r: true });
  });
  it("STORY-087 scenario 15: printed in greyscale, no two slots are within 7 L* of each other", () => {
    const close = pairs.filter(([a, b]) => Math.abs(greyLightness(rgb(a)) - greyLightness(rgb(b))) < 7);
    expect(close).toEqual([]);
  });
  it("STORY-087 scenario 15: in normal colour vision no two slots are within a delta-E of 15", () => {
    const close = pairs.filter(([a, b]) => deltaE(rgb(a), rgb(b)) < 15);
    expect(close).toEqual([]);
  });
  it.each(CVD_KINDS)("STORY-087 scenario 15: under %s no two slots are within a delta-E of 15", (kind) => {
    const close = pairs.filter(([a, b]) => deltaE(simulate(rgb(a), kind), simulate(rgb(b), kind)) < 15);
    expect(close).toEqual([]);
  });
  it("STORY-087 scenario 15 (control): the detector reports two near-identical colours", () => {
    expect(Math.abs(greyLightness(hexToRgb("#e69f00")) - greyLightness(hexToRgb("#56b4e9")))).toBeLessThan(7);
  });
});

describe("STORY-087 scenario 1 / Tokens AC1: every themed utility is a runtime custom property", () => {
  const theme = /@theme inline\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const decls = [...theme.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()] as const);
  it("STORY-087 scenario 1: the @theme block resolves every colour, radius, shadow and font through var(--n-*)", () => {
    expect(decls.length).toBeGreaterThan(25);
    expect(decls.filter(([, v]) => !/^var\(--n-[\w-]+\)$/.test(v))).toEqual([]);
  });
  it("STORY-087 scenario 1: the palette is declared once, on :root, as custom properties (nothing is compiled into a utility)", () => {
    for (const name of ["--n-primary", "--n-accent", "--n-canvas", "--n-fg", "--n-surface", "--n-radius", "--n-font-sans"]) expect(css).toMatch(new RegExp(`:root\\s*\\{[\\s\\S]*${name}:`));
  });
  it("Tokens AC1 (owner decision 5): the operator app carries no dark-mode block; it is the platform default theme", () => {
    expect(css).not.toMatch(/prefers-color-scheme|\.dark\b|data-theme/);
  });
});

describe("STORY-087 scenario 4 / Tokens AC4: fonts are self-hosted", () => {
  it("STORY-087 scenario 4: no stylesheet or module references a font CDN or next/font/google", () => {
    const sources = [css, readFileSync(join(ROOT, "lib/design/font.ts"), "utf8"), readFileSync(join(ROOT, "app/layout.tsx"), "utf8"), readFileSync(join(ROOT, "app/layout.portal.tsx"), "utf8")];
    for (const s of sources) {
      expect(s).not.toMatch(/fonts\.(googleapis|gstatic)\.com|use\.typekit|fonts\.bunny|cdn\.jsdelivr|unpkg\.com/);
      expect(s).not.toMatch(/next\/font\/google/);
      expect(s).not.toMatch(/@import\s+url\(\s*["']?https?:/);
    }
  });
  it("STORY-087 scenario 4: the font file is a local woff2 from the installed package", () => {
    expect(readFileSync(join(ROOT, "lib/design/font.ts"), "utf8")).toMatch(/next\/font\/local[\s\S]*node_modules\/@fontsource-variable\/geist\/files\/[\w-]+\.woff2/);
  });
});

describe("NFR-UI-01 / Baseline AC2: focus and motion are global rules, not per-component hopes", () => {
  it("shows a focus ring on :focus-visible and respects prefers-reduced-motion", () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 0\.01ms[\s\S]*transition-duration: 0\.01ms/);
  });
});
