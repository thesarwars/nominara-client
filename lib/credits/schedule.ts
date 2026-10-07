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

/** Prompt activation beyond the free allowance (plans-and-entitlements §4). */
export const PROMPTS_PER_GENERATION_PASS = 15;

export function priceLabel(credits: number): string {
  return credits === 0 ? "free" : `${new Intl.NumberFormat("en-US").format(credits)} ${credits === 1 ? "credit" : "credits"}`;
}

/** A command-bar parse resolved by the server model; local and cached parses are free (api-specification §10). */
export const COMMAND_PARSE_CREDITS = 1;
