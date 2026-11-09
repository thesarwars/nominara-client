import { minPlanFor, PLAN_NAME } from "@/lib/plans/snapshot";

/**
 * FR-CMD-05: a disabled action names its reason and what unlocks it. The served parse gives a code
 * (`forbidden:<permission>`, `feature_not_in_plan:<key>`, `entitlement_exceeded:<key>`, `missing:<slot>`); this turns it into the sentence.
 */
export function describeDisabled(reason: string): string {
  const [kind, ...rest] = reason.split(":");
  const detail = rest.join(":");
  if (kind === "forbidden") return `Your role does not include ${detail}. Ask a workspace admin for access.`;
  if (kind === "missing") return `Name a ${detail} to run this on.`;
  if (kind === "feature_not_in_plan" || kind === "entitlement_exceeded") {
    const tier = minPlanFor(detail, (v) => (typeof v === "number" ? v > 0 : v === true || v === "unlimited"));
    const unlock = tier ? `the ${PLAN_NAME[tier]} plan` : "a higher plan or an add-on";
    return kind === "feature_not_in_plan" ? `Not in your plan. It is included from ${unlock}.` : `Your plan's limit is used up. ${unlock[0]!.toUpperCase()}${unlock.slice(1)} or an add-on raises it.`;
  }
  return "This action is not available to you right now.";
}
