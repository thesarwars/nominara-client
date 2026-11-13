import { cadenceLabel } from "@/lib/engines";
import type { PublicPlans } from "@/lib/api/contract";

export type PublishedEngine = PublicPlans["engines"][number];

/**
 * STORY-096 AC19 / FR-CRD-09: how often an engine is captured on a plan, read from the API's published `engines[].cadence_by_plan`
 * (`{ <plan>: { full, priority? } }`, runs per 30-day cycle), the same field the scheduler reads. A plan with no entry for the engine does not
 * schedule it ("not scheduled"); an entry with no `full` count is unknown, shown as "—", never guessed.
 */
export function freshnessFor(engine: PublishedEngine, tier: string): { label: string; detail: string | null } {
  const c = engine.cadence_by_plan[tier];
  if (!c) return { label: cadenceLabel(null), detail: null };
  const full = c["full"];
  if (typeof full !== "number") return { label: "—", detail: null };
  const priority = typeof c["priority"] === "number" ? c["priority"] : 0;
  return { label: cadenceLabel(full + priority), detail: priority > 0 ? `${full} full + ${priority} priority runs per 30 days` : null };
}
