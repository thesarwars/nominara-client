import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * STORY-087 Cost AC1: "The four documented cost and entitlement patterns exist as shared components". Pattern 1 (cost on the
 * control itself) and pattern 2 (free says "free") live in ONE component, `CostButton`. A priced control built from a bare
 * `<Button>` with a hand-formatted price is a control that can say `0 credits` for a free action, or nothing for a price that
 * failed to load. This guard fails on any `<Button>` whose label formats a price (priceLabel / fmtCredits / a credits figure).
 */
const ROOT = join(__dirname, "..");
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}
// `estimate.credits` / `quote.credits` are the credit figures; a pack's `p.credits` is what a PURCHASE grants (it is bought in dollars), so it is not matched.
const PRICED = /priceLabel\(|fmtCredits\(|\b(?:estimate|quote|q)\.credits\b/;
/** A label held in a variable and rendered by a bare Button is how a price slips past the element scan. */
const PRICED_LABEL_CONST = /const \w*Label\s*=[^;\n]*(?:priceLabel\(|fmtCredits\()/;
/** Every `<Button …>…</Button>` element in a source, with its line. */
export function bareButtonsThatCarryAPrice(source: string): { line: number; text: string }[] {
  const hits: { line: number; text: string }[] = [];
  for (const m of source.matchAll(/<Button\b[\s\S]*?<\/Button>/g)) {
    if (PRICED.test(m[0])) hits.push({ line: source.slice(0, m.index).split("\n").length, text: m[0].split("\n")[0]!.trim().slice(0, 80) });
  }
  for (const m of source.matchAll(new RegExp(PRICED_LABEL_CONST.source, "g"))) hits.push({ line: source.slice(0, m.index).split("\n").length, text: m[0].slice(0, 80) });
  return hits;
}

describe("STORY-087 Cost AC1: every priced control is a CostButton", () => {
  it("STORY-087 Cost AC1: no bare <Button> in components/ or app/ formats a price in its label", () => {
    const offenders = [...walk(join(ROOT, "components")), ...walk(join(ROOT, "app"))]
      .filter((f) => !f.endsWith("components/cost/CostButton.tsx"))
      .flatMap((f) => bareButtonsThatCarryAPrice(readFileSync(f, "utf8")).map((h) => `${f.slice(ROOT.length + 1)}:${h.line}  ${h.text}`));
    expect(offenders).toEqual([]);
  });

  it("STORY-087 Cost AC1 (the guard can fail): a bare Button with a price in its label is caught; a CostButton is not", () => {
    expect(bareButtonsThatCarryAPrice(`<Button onClick={go}>\n  Run — {priceLabel(10)}\n</Button>`)).toHaveLength(1);
    expect(bareButtonsThatCarryAPrice(`<Button>Run — {fmtCredits(n)}</Button>`)).toHaveLength(1);
    expect(bareButtonsThatCarryAPrice(`<CostButton credits={10}>Run</CostButton>`)).toHaveLength(0);
    expect(bareButtonsThatCarryAPrice(`<Button>Cancel</Button>`)).toHaveLength(0);
    expect(bareButtonsThatCarryAPrice("const runLabel = `Run — ${priceLabel(n)}`;")).toHaveLength(1);
    expect(bareButtonsThatCarryAPrice(`<Button aria-label={\`Buy, \${p.credits} credits\`}>Buy</Button>`)).toHaveLength(0);
  });
});
