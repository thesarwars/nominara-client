import type { PromptGenerationResult } from "@/lib/api/contract";

/**
 * Decision 112(b). A generation pass fills an archetype only from what the project really knows (the API's archetype
 * grammar, `src/lib/promptgen/archetypes.ts`): every surface template needs its slots filled. This mirrors, per
 * archetype, which inputs at least one of its templates needs beyond the brand — so a `represented: false` in the
 * API's coverage can be said as "add X". Kept in step with the grammar by hand: a template change there is a change here.
 */
export type Need = "category" | "competitors" | "verticals" | "size" | "personas" | "capabilities" | "integrations" | "compliance";

const ORDER: readonly Need[] = ["category", "competitors", "verticals", "size", "personas", "capabilities", "integrations", "compliance"];

export const NEED_LABEL: Record<Need, string> = {
  category: "a category",
  competitors: "competitors",
  verticals: "verticals",
  size: "company size",
  personas: "buyer roles",
  capabilities: "product capabilities",
  integrations: "integrations",
  compliance: "compliance standards",
};

/** `segment` is derived from a vertical, a size band or a persona: any one of the three fills it. */
const SEGMENT: Need[][] = [["category", "verticals"], ["category", "size"], ["category", "personas"]];

/** Per archetype, the alternative input sets that fill at least one of its templates (the brand is always known). */
export const NEEDS: Record<string, Need[][]> = {
  recommendation: SEGMENT,
  head_to_head: [["competitors", "personas"], ...SEGMENT],
  alternatives: [["competitors"], ["category"]],
  use_case_fit: [["capabilities"]],
  pricing_value: [["category", "size"]],
  integration_capability: [["category", "integrations"]],
  objection_risk: [[]],
  migration_switching: [["competitors"], ["category"]],
  compliance_security: [["category", "compliance"]],
  scale_fit: [["category", "size"]],
  vertical_fit: [["category", "verticals"]],
  feature_specific: [["category", "capabilities"]],
  implementation_effort: [["category", "size"]],
  support_quality: [["category"]],
  buyer_shortlist: SEGMENT,
};

export const ARCHETYPE_KEYS = Object.keys(NEEDS);

/** Which archetypes a project with these inputs can fill (the brand is assumed). The demo backend's coverage reads this. */
export function fillableArchetypes(has: Partial<Record<Need, boolean>>): string[] {
  return ARCHETYPE_KEYS.filter((a) => NEEDS[a]!.some((set) => set.every((need) => has[need] === true)));
}

export interface CoverageHint {
  missing: number;
  /** What to add, the one that unlocks the most missing archetypes first. */
  needs: Need[];
  text: string;
}

/** A pass with no coverage report (an older or partial answer) gets no hint rather than a guess. */
export function coverageHint(coverage: PromptGenerationResult["coverage"] | undefined): CoverageHint | null {
  if (!Array.isArray(coverage)) return null;
  const known = coverage.filter((c) => c.intent_archetype in NEEDS);
  const missing = known.filter((c) => !c.represented).map((c) => c.intent_archetype);
  if (missing.length === 0) return null;
  // The category is known when an archetype that needs nothing else is represented.
  const hasCategory = known.some((c) => c.represented && (c.intent_archetype === "support_quality" || c.intent_archetype === "alternatives"));

  const unlocks = new Map<Need, number>();
  for (const archetype of missing) {
    const sets = NEEDS[archetype]!.map((set) => set.filter((need) => !(need === "category" && hasCategory)));
    const smallest = Math.min(...sets.map((set) => set.length));
    const named = new Set(sets.filter((set) => set.length === smallest).flat());
    for (const need of named) unlocks.set(need, (unlocks.get(need) ?? 0) + 1);
  }
  const needs = [...unlocks.keys()].sort((a, b) => unlocks.get(b)! - unlocks.get(a)! || ORDER.indexOf(a) - ORDER.indexOf(b));
  // Decision 112(e): only the category and competitors can be set today; everything else is named as one thing not yet editable.
  const settable = needs.filter((need) => need === "category" || need === "competitors").map((need) => NEED_LABEL[need]);
  const profile = needs.some((need) => need !== "category" && need !== "competitors");
  const n = missing.length;
  const subject = `${n} question type${n === 1 ? " needs" : "s need"}`;
  const PROFILE = "a fuller brand profile (company size, buyer roles and similar), which isn't editable yet";
  const text =
    settable.length === 0
      ? `${subject} ${PROFILE}.`
      : `${subject} more about your brand: add ${settable.join(" and ")}.${profile ? ` Some also need ${PROFILE}.` : ""}`;
  return { missing: n, needs, text };
}
