// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunEstimate } from "@/lib/api/contract";
import { CostModal } from "@/components/cost/CostModal";
import { METRIC_COPY } from "@/lib/copy/metrics";

// STORY-089 Cost modal (page-inventory §3, FR-CST-01..05). Each `it` names the story's test scenario row.
const est = (over: Partial<RunEstimate> = {}): RunEstimate =>
  ({
    credits: 500, forecast: { planned_cells: 120, live_cells: 90, cached_cells: 30, cached_by_layer: { l1: 30, l2: 0 } }, prompt_count: 40, engine_keys: ["gemini", "chatgpt", "claude"], capturable: true, credits_charged: 0,
    wallet: { available: 2400, after: 1900, shortfall: null, cycle_end: "2026-11-01" }, scans_affordable: 4, confirmation: { required: true, reasons: ["credits_above_threshold"] }, ...over,
  }) as RunEstimate;

afterEach(() => cleanup());

describe("STORY-089 scenario 18 · Modal AC1: scope, exact price, wallet before and after, remaining runs, the free-schedule reminder, no range", () => {
  it("renders every element of the confirmation from the server's estimate", () => {
    render(<CostModal open onOpenChange={vi.fn()} title="Run deep scan — HubSpot CRM" estimate={est()} engineCount={3} priceChanged={null} shortfall={null} busy={false} onConfirm={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    const text = dialog.textContent ?? "";
    expect(text).toMatch(/Every tracked prompt on every engine — 40 × 3 = 120 answers/);
    expect(text).toContain("500 credits — flat");
    expect(text).toMatch(/2,400 available.*1,900 after/);
    expect(text).toContain("4 more scans this cycle");
    expect(text).toContain(METRIC_COPY.scheduled_runs_free);
    expect(screen.getByRole("button", { name: /Confirm — 500/ })).toBeInTheDocument();
  });

  it("states no estimate and no range: one figure, no 'about', 'up to', 'between', '~' or 'from X to Y' price", () => {
    render(<CostModal open onOpenChange={vi.fn()} title="Run deep scan — HubSpot CRM" estimate={est()} engineCount={3} priceChanged={null} shortfall={null} busy={false} onConfirm={vi.fn()} />);
    const text = screen.getByRole("dialog").textContent ?? "";
    expect(text).not.toMatch(/~|≈|\babout\b|\bup to\b|\bbetween\b|\bestimate[ds]?\b|\bapprox/i);
    expect(text).not.toMatch(/\d[\d,]*\s*[–-]\s*\d[\d,]*\s*credits/);
  });
});

/**
 * STORY-089 scenario 19 · Modal AC2: "All modal copy comes from the shared schedule constant — no hardcoded number in the
 * component." The guard walks the executed source with the TypeScript parser (the artifact, not a regex over it): any
 * numeric literal, and any digit in rendered text or in a string, fails — except presentation the modal does not state as a
 * figure: an Icon `size`, and Tailwind classes in `className`. A price, a count or a threshold typed into the file fails.
 */
const MODAL_FILES = ["components/cost/CostModal.tsx", "components/cost/ShortfallPanel.tsx"];
const literalsIn = (file: string) => literalsInSource(readFileSync(join(__dirname, "..", file), "utf8"), file);
function literalsInSource(src: string, file: string): string[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: string[] = [];
  const attrName = (n: ts.Node): string | null => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (ts.isJsxAttribute(p)) return p.name.getText(sf);
    return null;
  };
  const visit = (n: ts.Node) => {
    const allowed = ["size", "className"].includes(attrName(n) ?? "");
    if (ts.isNumericLiteral(n) && !allowed) out.push(`${n.getText(sf)} @${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
    if (ts.isJsxText(n) && /\d/.test(n.getText(sf))) out.push(`"${n.getText(sf).trim()}" @${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) && /\d/.test(n.text) && !allowed && !ts.isImportDeclaration(n.parent))
      out.push(`"${n.text}" @${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe("STORY-089 scenario 19 · Modal AC2: no numeric literal in the modal", () => {
  it.each(MODAL_FILES)("%s carries no hardcoded number", (file) => {
    expect(literalsIn(file)).toEqual([]);
  });

  it("the guard itself catches a typed price (proved against a fixture, not only by passing)", () => {
    const fixture = 'export const X = () => <p className="w-[72px]">Costs 500 credits <Icon size={12} /> {fmt(25)} {`${n} of 3`}</p>;';
    expect(literalsInSource(fixture, "fixture.tsx").map((l) => l.replace(/ @\d+$/, ""))).toEqual(['"Costs 500 credits"', "25", '" of 3"']);
  });
});
