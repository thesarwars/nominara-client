import type { Problem } from "@/lib/api/contract";
import { minPlanFor, PLAN_NAME, TIERS, type EntitlementValue, type Tier } from "@/lib/plans/snapshot";

/**
 * STORY-087 AC25: an entitlement refusal that arrives AFTER the click (a race, a plan change in another tab) says which plan unlocks
 * the thing. The API's two codes (plans-and-entitlements §9): `feature_not_in_plan` {key, min_plan} is an upgrade only;
 * `entitlement_exceeded` {key, limit, current} is a plan with a higher limit or an add-on. The server's own sentence carries its
 * figures, so the structural one is kept and the remedy appended; a feature refusal gets the plan-named sentence. Any other code is
 * not an entitlement refusal (null), so a caller falls through to its own handling.
 */
const asTier = (v: unknown): Tier | null => (typeof v === "string" && (TIERS as readonly string[]).includes(v) ? (v as Tier) : null);
const granted = (v: EntitlementValue): boolean => v === true || (typeof v === "number" && v > 0) || (typeof v === "string" && !["", "off", "none", "false"].includes(v));

export function entitlementRefusal(p: Pick<Problem, "code" | "message" | "details">): string | null {
  const key = typeof p.details?.key === "string" ? p.details.key : null;
  if (p.code === "feature_not_in_plan") {
    const tier = asTier(p.details?.min_plan) ?? (key ? minPlanFor(key, granted) : null);
    return tier ? `This is not in your plan. It is included from the ${PLAN_NAME[tier]} plan.` : "This is not in your plan. It needs a higher plan.";
  }
  if (p.code === "entitlement_exceeded") {
    const limit = p.details?.limit;
    const tier = key && typeof limit === "number" ? minPlanFor(key, (v) => v === "unlimited" || v === "uncapped" || (typeof v === "number" && v > limit)) : null;
    const remedy = tier ? `The ${PLAN_NAME[tier]} plan raises this limit, and an add-on can too.` : "A higher plan or an add-on raises this limit.";
    return `${p.message.replace(/\s+$/, "")}${/[.!?]$/.test(p.message.trim()) ? "" : "."} ${remedy}`;
  }
  return null;
}
