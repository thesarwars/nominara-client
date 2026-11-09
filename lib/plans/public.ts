import type { PublicPlans } from "@/lib/api/contract";
import type { EntitlementValue, Tier } from "./snapshot";

/**
 * Reads of GET /v1/public/plans (STORY-103 AC8). A key the API does not publish for a plan is absent from that plan's body:
 * absent is `undefined` here, never a guessed value.
 */
export function publicValue(plans: PublicPlans, tier: Tier, key: string): EntitlementValue | undefined {
  return plans.plans.find((p) => p.key === tier)?.entitlements[key];
}

/** The comparison rows the API publishes for at least one plan, in the given order. A deferred key has no row at all. */
export function publishedRows<R extends readonly [string, ...unknown[]]>(plans: PublicPlans, rows: readonly R[]): R[] {
  return rows.filter(([key]) => plans.plans.some((p) => key in p.entitlements));
}
