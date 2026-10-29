// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * STORY-094 repository guards. This repo enforces its content rules as tests over the source (see
 * guards.test.ts); there is no custom ESLint rule. These run in `pnpm test`, which is a blocking gate.
 */
const ROOT = join(__dirname, "..");
function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(p)) out.push(p);
  }
  return out;
}
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** Causal phrasing about a measured change: forbidden in task, milestone, plan and AUX copy (FR-AP-UI-05, NFR-ANL-05). */
export const CAUSAL = /\bcaus(?:ed|es|ing|e of)\b|because of|\bas a result of\b|\bresulted in\b|\bled to\b|\bthanks to\b|\bdriven by (?:your|this|the) (?:fix|task|change)\b|\bthis (?:fix|task|change) (?:improved|raised|lifted|boosted|increased)\b/i;

/**
 * Scan by default: every .ts/.tsx under components/ and lib/ is a copy surface, so a new surface is covered without anyone
 * remembering to list it. Only string, template and JSX text tokens are scanned, so comments (not rendered) are ignored. Exclusions are justified here and nowhere else.
 */
const EXCLUDED: Record<string, string> = {
  "lib/demo/tools.ts": "simulated third-party engine answer text, not Nominara impact copy",
};
/**
 * Rendered text is collected from the compiler's token tree, never by stripping comments with a regex: a regex cannot tell a
 * glob such as "src/**\/*.ts" or a "//" inside a string from a real comment, and silently skips the copy after it.
 */
export function copyStrings(path: string, src: string): string[] {
  const sf = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) out.push(n.text);
    else if (ts.isJsxText(n)) out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
export function causalOffenders(paths: string[], readFn: (p: string) => string): string[] {
  return paths.filter((f) => !(f in EXCLUDED) && copyStrings(f, readFn(f)).some((t) => CAUSAL.test(t)));
}
const COPY_SURFACES = [...files("components"), ...files("lib")].filter((f) => !/\.(test|spec)\.tsx?$/.test(f));

describe("STORY-094 guards", () => {
  it("STORY-094-G21 FR-AP-UI-05: the causal-phrasing matcher rejects causal task copy and passes the observational caveat", () => {
    for (const bad of ["This fix caused +6.4", "Visibility rose because of this task", "The task led to a gain", "Gain resulted in more citations", "This change improved visibility", "thanks to your fix"]) expect(bad).toMatch(CAUSAL);
    for (const ok of ["Observational; concurrent changes are not controlled for.", "+6.4 visibility over 14 d, medium confidence", "Missing: Product.offers absent"]) expect(ok).not.toMatch(CAUSAL);
  });

  it("STORY-094-G21b FR-AP-UI-05: no task, milestone, plan or AUX copy asserts causation", () => {
    expect(COPY_SURFACES).toContain("lib/charts/MilestonePin.tsx");
    expect(COPY_SURFACES).toContain("lib/demo/tasks.ts");
    expect(causalOffenders(COPY_SURFACES, read)).toEqual([]);
  });

  it("STORY-094-G21c FR-AP-UI-05: the scan reports a causal string planted in a surface outside any fixed list, and ignores comments", () => {
    const planted = (p: string) => (p === "lib/charts/MilestonePin.tsx" ? `${read(p)}\nconst x = "This fix caused +6.4";` : read(p));
    expect(causalOffenders(COPY_SURFACES, planted)).toEqual(["lib/charts/MilestonePin.tsx"]);
    const demoTitle = (p: string) => (p === "lib/demo/tasks.ts" ? `${read(p)}\nconst t = { title: "Visibility rose because of this task" };` : read(p));
    expect(causalOffenders(COPY_SURFACES, demoTitle)).toEqual(["lib/demo/tasks.ts"]);
    expect(causalOffenders(["x.ts"], () => "// this caused it\n/* led to */\nconst a = 1;")).toEqual([]);
  });

  it("STORY-094-G21d FR-AP-UI-05: causal copy after a glob or slash-bearing string is still found, and comment-looking text inside strings is not a comment", () => {
    const afterGlob = 'const g = "src/**"; const t = "This fix caused +6.4"; const h = "**/*.ts";';
    expect(causalOffenders(["x.ts"], () => afterGlob)).toEqual(["x.ts"]);
    const afterSlashes = 'const g = "src//"; const t = "This fix caused +6.4";';
    expect(causalOffenders(["y.tsx"], () => afterSlashes)).toEqual(["y.tsx"]);
    const inJsx = "export const C = () => <p>Visibility rose because of this task</p>;";
    expect(causalOffenders(["z.tsx"], () => inJsx)).toEqual(["z.tsx"]);
    const tpl = "const t = `gain ${n} resulted in more`;";
    expect(causalOffenders(["t.ts"], () => tpl)).toEqual(["t.ts"]);
    expect(causalOffenders(["c.ts"], () => 'const g = "src/**/*.ts"; // this caused it\n/* led to */')).toEqual([]);
  });

  it("STORY-094-G13 FR-AP-UI-01: no manual-ordering field exists anywhere in the client's task code", () => {
    const ordering = /\b(?:lane_order|sort_order|manual_order|display_order|rank_override|reorder\w*|draggable|onDragStart|onDrop)\b/;
    const surfaces = [...files("components/plan"), "lib/api/tasks.ts", "lib/api/task-model.ts", "lib/api/pending.ts"];
    expect(surfaces.filter((f) => ordering.test(read(f)))).toEqual([]);
  });

  it("STORY-094-G22 FR-AP-UI-06: neither screen has a deploy control", () => {
    const deploy = /<Button[^>]*>[^<]*\b(?:deploy|publish live|push live)\b/i;
    const surfaces = [...files("components/plan"), ...files("components/aux"), "components/patch/PatchBlock.tsx"];
    expect(surfaces.filter((f) => deploy.test(read(f)))).toEqual([]);
  });

  it("STORY-094-G7 FR-AX-UI-04: the finding wrapper cannot send a resolved status", () => {
    const src = read("lib/api/aux.ts");
    const sig = src.slice(src.indexOf("export async function updateFinding"), src.indexOf("export async function createFindingTask"));
    expect(sig).not.toMatch(/resolved/);
    expect(sig).toMatch(/"acknowledged" \| "open"/);
  });
});
