// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * STORY-096 AC17 / scenario 17: "a hardcoded limit fails the build". A limit on the plan and billing screens is resolved from
 * GET /v1/billing/entitlements; a number typed into the source is a second copy of the truth. This repo enforces content rules as
 * tests over the source (see guards.test.ts), so this runs in `pnpm test`, a blocking gate.
 *
 * The question is inverted from "is this numeral in a shape I recognise": every standalone number in these files is a violation
 * unless it is zero/one or is named below WITH ITS REASON. A const table, a call argument, a template part, JSX text and a string
 * are all caught, because the walk is over the compiler's token tree.
 */
const ROOT = join(__dirname, "..");
export const SCANNED = [
  "components/settings/PlanSettings.tsx",
  "components/settings/BillingSettings.tsx",
  "components/settings/CreditPacks.tsx",
  "components/settings/PlanChangeDialog.tsx",
  "components/settings/DowngradeKeepChoice.tsx",
  "components/billing/PauseBadge.tsx",
  "lib/billing/plan-rows.ts",
];

/**
 * Numbers allowed by NAMED DECLARATION, each with why it is not a plan limit. A declaration's whole initializer is exempt; a bare
 * numeral anywhere else in the file is still a violation, so `keepRate ?? 2` or "2 credits per prompt" in the same file fails.
 * Adding a plan limit here is the defect this test exists to catch.
 */
export const ALLOWED_DECLARATIONS: Record<string, Record<string, string>> = {
  "components/settings/PlanSettings.tsx": { HTTP_FORBIDDEN: "HTTP status compared to a refusal, not a limit" },
  "components/settings/BillingSettings.tsx": {
    ID_SHORT: "characters of an id shown where only the id is known; display length, not a plan entitlement",
    LEDGER_PAGE: "ledger page size requested from the API",
    LEDGER_EXPORT_PAGE: "ledger export page size requested from the API",
    EXPORT_MAX_PAGES: "how many export pages one CSV follows before it says it is partial; not a plan entitlement",
    AUTO_TOPUP_MAX_PER_CYCLE: "the contract's input bound (contracts/billing/auto-topup.schema.ts), not a plan entitlement",
    TOPUP_FORM_DEFAULT: "form defaults offered when switching auto top-up on; the operator edits them before saving",
  },
  "components/settings/CreditPacks.tsx": { DEFAULT_POLL_MS: "a polling interval" },
};

/** Declarations exempt in every file, with why. */
const EXEMPT_DECLARATIONS: Record<string, string> = {
  WORDS: "spells an entitlement ENUM value the endpoint sends (e.g. '3_core'); the value arrives from the server, this only re-letters it",
};

const STANDALONE_NUMBER = /(?<![\w.\-/:])\d[\d,.]*(?![\w\-/])/g;

export function limitLiterals(path: string, src: string, allowedDecls: Record<string, string> = ALLOWED_DECLARATIONS[path] ?? {}): string[] {
  const sf = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const at = (n: ts.Node) => `${path}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && (n.name.text in EXEMPT_DECLARATIONS || n.name.text in allowedDecls)) return;
    if (ts.isNumericLiteral(n)) {
      const isIconSize = ts.isJsxExpression(n.parent) && ts.isJsxAttribute(n.parent.parent) && n.parent.parent.name.getText() === "size";
      if (!isIconSize && n.text !== "0" && n.text !== "1") out.push(`${at(n)} numeral ${n.text}`);
    } else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) {
      // Import specifiers are not copy.
      if (ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent)) return;
      for (const m of n.text.match(STANDALONE_NUMBER) ?? []) if (m !== "0" && m !== "1") out.push(`${at(n)} number ${m} in text ${JSON.stringify(n.text.slice(0, 60))}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe("STORY-096 scenario 17: no hardcoded limit on the plan and billing screens", () => {
  for (const file of SCANNED) {
    it(`scenario 17: ${file} types no limit; every number is resolved from the entitlements endpoint or named with its reason`, () => {
      expect(limitLiterals(file, readFileSync(join(ROOT, file), "utf8"))).toEqual([]);
    });
  }

  it("scenario 17: the scanner catches every shape a plan table would be typed in (fixtures)", () => {
    const shapes: Record<string, string> = {
      "a const table": `const PLAN_FALLBACK = { projects: 5, seats: 3 }; export const x = PLAN_FALLBACK;`,
      "a call argument": `export const x = formatInteger(5);`,
      "an expression container": `export const x = <p>{7}</p>;`,
      "bare JSX text": `export const x = <p>Up to 25 pages</p>;`,
      "a string prop": `export const x = <Limit label="5 projects" />;`,
      "a template part": "export const x = `${name}: 12 seats`;",
      "an array of limits": `export const x = [10, 25, 50];`,
    };
    for (const [shape, src] of Object.entries(shapes)) expect(limitLiterals("fixture.tsx", src, {}), shape).not.toEqual([]);
  });

  it("scenario 17: zero, one, class names, icon sizes and identifiers are not limits (the scanner is not a blanket ban)", () => {
    const src = `export const x = <p className="py-1.5 w-72 sm:grid-cols-4 text-2xs"><Icon size={14} />{items[0]} {n === 1 ? "credit" : "credits"} free at 0 credits</p>;`;
    expect(limitLiterals("fixture.tsx", src, {})).toEqual([]);
  });

  it("scenario 17: an allow-list entry is a named declaration, so a number allowed there is still a violation anywhere else, in the same file or another", () => {
    expect(limitLiterals("components/settings/PlanSettings.tsx", `export const x = 200;`)).toEqual(["components/settings/PlanSettings.tsx:1 numeral 200"]);
    const same = `const LEDGER_PAGE = 50;\nexport const a = keepRate ?? 2;\nexport const b = <p>2 credits per prompt</p>;\nexport const c = limit ?? 50;`;
    expect(limitLiterals("components/settings/BillingSettings.tsx", same)).toEqual([
      "components/settings/BillingSettings.tsx:2 numeral 2",
      "components/settings/BillingSettings.tsx:3 number 2 in text \"2 credits per prompt\"",
      "components/settings/BillingSettings.tsx:4 numeral 50",
    ]);
  });

  it("scenario 17: a limit placed in the copy constants these screens render is caught too", () => {
    const copy = readFileSync(join(ROOT, "lib/copy/metrics.ts"), "utf8");
    const slice = copy.slice(copy.indexOf("export const TEAM_COPY"), copy.indexOf("export const RETENTION_COPY"));
    expect(slice).toContain("ADDON_COPY");
    expect(limitLiterals("lib/copy/metrics.ts", slice)).toEqual([]);
    expect(limitLiterals("lib/copy/metrics.ts", `export const ADDON_COPY = { seats: "5 seats included" };`)).not.toEqual([]);
  });
});
