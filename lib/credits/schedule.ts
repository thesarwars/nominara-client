/**
 * The credit schedule — ONE shared constant (FR-CRD-02, FR-CST-01). Every credit-spending control,
 * modal and label reads its figure from here or from the resolved entitlements; a numeric literal
 * in a component is a review rejection.
 *
 * The flat deep-scan price is per plan and comes from `deep_scan.credits` in GET /billing/entitlements.
 * Tool prices are the schedule below (page-inventory §3 tools strip).
 */
export type ToolKey = "visibility_scan" | "prompt_research" | "competitor_finder" | "aux_audit" | "schema_builder" | "compare_runs";

export interface ToolPrice {
  key: ToolKey;
  name: string;
  href: string;
  /** Each part renders on the tile; 0 renders "free", never blank (FR-DASH-08). */
  parts: { credits: number; unit?: string; scope?: string }[];
  /**
   * The boolean entitlement that gates this tool, when a plan excludes it (FR-DASH-08: "a tool outside the plan renders
   * disabled, naming the plan that unlocks it"). NONE is set today: plans-and-entitlements.md defines no per-tool key and
   * every tier carries all six tools (only engine sets and daily caps differ). A key added here gates the tile with no
   * other change. A daily cap reaching 0 is a quota, not an entitlement, and never disables a tile through this.
   */
  entitlement?: string;
}

export const TOOL_SCHEDULE: readonly ToolPrice[] = [
  { key: "visibility_scan", name: "Visibility Scan", href: "/tools/visibility-scan", parts: [{ credits: 10 }] },
  {
    key: "prompt_research",
    name: "Prompt Research",
    href: "/tools/prompt-research",
    parts: [
      { credits: 1, unit: "prompt kept" },
      { credits: 5, unit: "answer" },
    ],
  },
  { key: "competitor_finder", name: "Competitor Finder", href: "/tools/competitor-finder", parts: [{ credits: 1 }] },
  {
    key: "aux_audit",
    name: "AUX Audit",
    href: "/tools/aux-audit",
    parts: [
      { credits: 0, scope: "site files" },
      { credits: 10, scope: "≤25 pages" },
    ],
  },
  { key: "schema_builder", name: "Schema Builder", href: "/tools/schema-builder", parts: [{ credits: 0 }] },
  { key: "compare_runs", name: "Compare Runs", href: "/tools/compare-runs", parts: [{ credits: 0 }] },
] as const;

/** The launcher groups the six tools by what they do (FR-DASH-08). Every tool is in exactly one group. */
export const TOOL_GROUPS: readonly { title: string; blurb: string; tools: readonly ToolKey[] }[] = [
  { title: "See what AI says", blurb: "Ask the engines", tools: ["visibility_scan", "competitor_finder", "prompt_research"] },
  { title: "Fix how AI reads your site", blurb: "Check and write", tools: ["aux_audit", "schema_builder"] },
  { title: "See what changed", blurb: "Compare saved results", tools: ["compare_runs"] },
];

/** Prompt activation beyond the free allowance (plans-and-entitlements §4). */
export const PROMPTS_PER_GENERATION_PASS = 15;

export function priceLabel(credits: number): string {
  return credits === 0 ? "free" : `${new Intl.NumberFormat("en-US").format(credits)} ${credits === 1 ? "credit" : "credits"}`;
}

/**
 * A command-bar parse sent to the server. 0: the 2026-10-08 lead decision — the server parse is grammar plus cache only
 * (no model parse is built), and the served contract types `cost.credits` as the literal 0. Local and cached parses are
 * free too. api-specification §10 still lists a priced model parse; that row needs a docs change (STORY-089 report).
 */
export const COMMAND_PARSE_CREDITS = 0;
