// @vitest-environment node
import { ESLint } from "eslint";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * STORY-116 AC13 / scenario 14: removing the measured-floor caveat from a figure fails LINT. Each case lints a mutated copy of the real
 * section through the repo's own eslint config, so the rule is proven wired, not just correct in isolation.
 */
const eslint = new ESLint({ cwd: process.cwd() });
const SECTION = "components/attribution/AttributionSection.tsx";
const source = readFileSync(SECTION, "utf8");
const lint = async (code: string, filePath = SECTION) => (await eslint.lintText(code, { filePath }))[0]!.messages.filter((m) => m.ruleId === "nominara/measured-floor");
const mutate = (from: string | RegExp, to: string) => {
  const out = source.replace(from, to);
  expect(out, `the mutation target is still in ${SECTION}`).not.toBe(source);
  return out;
};

describe("STORY-116 scenario 14: the measured-floor caveat cannot be omitted from a figure or an export", () => {
  it("STORY-116 scenario 14: the section as shipped passes", async () => {
    expect(await lint(source)).toEqual([]);
  });

  it("STORY-116 scenario 14: the frame that stops rendering the shared caveat fails", async () => {
    const msgs = await lint(mutate("<Icon name=\"info\" size={14} className=\"mt-0.5\" /> {ATTRIBUTION_COPY.floor}", "<Icon name=\"info\" size={14} className=\"mt-0.5\" />"));
    expect(msgs.map((m) => m.messageId)).toEqual(["frameWithoutCaveat"]);
  });

  it("STORY-116 scenario 14: a literal sentence in place of the shared constant fails (the caveat is not re-worded in a component)", async () => {
    const msgs = await lint(mutate("{ATTRIBUTION_COPY.floor}\n      </p>", "A measured floor.\n      </p>"));
    expect(msgs.map((m) => m.messageId)).toEqual(["frameWithoutCaveat"]);
  });

  // The frame swapped for a plain <div> puts every figure outside it; re-wrapping one figure in the frame leaves the other reported.
  const unframed = () => mutate("<MeasuredFloor>\n              <p className=\"text-ui text-fg-2\">{ATTRIBUTION_COPY.threeSignals}</p>", "<div>\n              <p className=\"text-ui text-fg-2\">{ATTRIBUTION_COPY.threeSignals}</p>").replace("</MeasuredFloor>\n          ) : null}", "</div>\n          ) : null}");

  it("STORY-116 scenario 14: the totals and the by-page table outside the frame both fail", async () => {
    const msgs = await lint(unframed());
    expect(msgs.map((m) => m.message).join("\n")).toMatch(/<AttributionTotals>/);
    expect(msgs.map((m) => m.message).join("\n")).toMatch(/<table>/);
    expect(msgs.every((m) => m.messageId === "figureOutsideFrame")).toBe(true);
  });

  it("STORY-116 scenario 14: the totals taken out of the frame fail on their own", async () => {
    const msgs = await lint(unframed().replace(/(\{r\.totals && <AttributionTotals [^\n]*\/>\})/, "<MeasuredFloor>$1</MeasuredFloor>"));
    expect(msgs.map((m) => m.message).join("\n")).not.toMatch(/<AttributionTotals>/);
    expect(msgs.map((m) => m.message).join("\n")).toMatch(/<table>/);
  });

  it("STORY-116 scenario 14: the by-page table taken out of the frame fails on its own", async () => {
    const msgs = await lint(unframed().replace(/(\{r\.totals && <AttributionTotals [^\n]*\/>\})/, "<MeasuredFloor>$1</MeasuredFloor>"));
    expect(msgs.every((m) => m.messageId === "figureOutsideFrame")).toBe(true);
    expect(msgs.map((m) => m.message).join("\n")).toMatch(/<table>/);
    expect(msgs.map((m) => m.message).join("\n")).not.toMatch(/<AttributionTotals>/);
  });

  it("STORY-116 scenario 14: a new figure component imported into the section and rendered outside the frame fails by default (no allow-list to extend)", async () => {
    const code = source.replace('import { GscCorrelation }', 'import { BrandNewFigures } from "./BrandNewFigures";\nimport { GscCorrelation }').replace("{/* eslint-disable-next-line nominara/measured-floor", "<BrandNewFigures />\n      {/* eslint-disable-next-line nominara/measured-floor");
    const msgs = await lint(code);
    expect(msgs.map((m) => m.messageId)).toContain("figureOutsideFrame");
    expect(msgs.some((m) => m.message.includes("BrandNewFigures"))).toBe(true);
  });

  it("STORY-116 scenario 14: the one component deliberately outside the frame (Search Console, Google's own figures) is exempted by a visible, reasoned comment at the use site", () => {
    expect(source).toMatch(/eslint-disable-next-line nominara\/measured-floor -- [^\n]{20,}\*\/\}\s*<GscCorrelation /);
  });
});
