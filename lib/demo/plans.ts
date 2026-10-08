/**
 * DEMO ONLY. Plan facts the demo backend needs beyond the entitlement snapshot.
 */
import { planValue, TIERS, type Tier } from "@/lib/plans/snapshot";

export { planValue, TIERS, type Tier };
export { resolveEntitlements } from "@/lib/plans/snapshot";

/** Engines a plan schedules (plans-and-entitlements §11). */
export const PLAN_ENGINES: Record<Tier, string[]> = {
  free: [],
  starter: ["perplexity", "google_aio", "chatgpt"],
  growth: ["perplexity", "google_aio", "chatgpt", "google_ai_mode"],
  business: ["perplexity", "google_aio", "chatgpt", "google_ai_mode", "gemini", "claude"],
  enterprise: ["perplexity", "google_aio", "chatgpt", "google_ai_mode", "gemini", "claude"],
};

/** Runs per 30-day cycle per engine, as engines.cadence_by_plan resolves it. */
export function cadenceRuns(tier: Tier, engine: string): number | null {
  if (!PLAN_ENGINES[tier].includes(engine)) return null;
  if (tier === "starter") return 4;
  if (tier === "growth") return 8;
  if (tier === "business") return engine === "gemini" || engine === "claude" ? 4 : 30;
  return 30;
}

export const CREDIT_PACKS = [
  { key: "starter_vault", display_name: "Starter Vault", credits: 1000, price_usd: "15.00", currency: "usd" },
  { key: "agency_vault", display_name: "Agency Vault", credits: 5000, price_usd: "50.00", currency: "usd" },
];
