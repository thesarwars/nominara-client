/**
 * Build-time snapshot of plans.entitlements (plans-and-entitlements.md §2), mirrored from
 * nominara-api's src/db/seed/plan-entitlements.ts. FR-CRD-15 allows exactly this for presentation:
 * the onboarding plan choice and "requires the X plan" gates read it. Limits for the CURRENT
 * workspace always come from GET /billing/entitlements, never from here.
 */
import type { Entitlements } from "@/lib/api/contract";

type V = number | boolean | string | null;
type Key = keyof Entitlements["entitlements"];
export type Tier = "free" | "starter" | "growth" | "business" | "enterprise";
export const TIERS: readonly Tier[] = ["free", "starter", "growth", "business", "enterprise"];
export const PLAN_NAME: Record<Tier, string> = { free: "Free", starter: "Starter", growth: "Growth", business: "Business", enterprise: "Enterprise" };

const MATRIX = [
  ["price.monthly_usd", 0, 49, 129, 349, "custom"],
  ["price.annual_usd", null, 490, 1290, 3490, "custom"],
  ["workspaces.owned_max", 1, 1, 1, 1, 1],
  ["projects.max", 0, 1, 3, 5, "custom"],
  ["projects.addon_allowed", false, false, true, true, null],
  ["prompts.max_per_project", null, 30, 40, 50, "custom"],
  ["prompts.max_total", 0, 30, 120, 250, "uncapped"],
  ["prompts.free_at_creation", null, 10, 10, 10, 10],
  ["prompts.credits_per_generated", null, 1, 1, 1, 1],
  ["seats.max", 1, 3, 7, 20, "unlimited"],
  ["seats.addon_allowed", false, true, true, true, null],
  ["competitors.max_per_project", null, 10, 10, 10, "custom"],
  ["engines.enabled", "none_tools_only", "3_core", 4, 6, "all_6_plus_private"],
  ["tools.engine_set", 2, 3, 4, 4, 4],
  ["tools.engines_selectable", false, false, false, false, false],
  ["deep_scan.credits", null, 100, 200, 500, "negotiated"],
  ["scan.cadence", null, "weekly", "twice_weekly", "daily_priority", "hourly_priority"],
  ["scan.runs_per_cycle", null, 4, 8, "4_full_plus_26_priority", "negotiated"],
  ["scan.priority_subset_size", null, null, null, 50, "50_default"],
  ["credits.included_per_cycle", 60, 450, 1200, 3000, "custom"],
  ["credits.lookups_per_day_max", 3, null, null, null, null],
  ["credits.nlp_parses_per_day_max", 20, null, null, null, null],
  ["credits.rollover_purchased_months", 12, 12, 12, 12, 12],
  ["credits.packs_purchasable", true, true, true, true, true],
  ["exports.pdf_per_cycle", 0, 0, 25, "unlimited", "unlimited"],
  ["exports.csv", false, false, true, true, true],
  ["share_links.enabled", false, false, "10_active", "50_active", "unlimited"],
  ["whitelabel.custom_domain", false, false, false, true, true],
  ["whitelabel.remove_branding", false, false, false, true, true],
  ["whitelabel.email_digest", false, false, false, "weekly", "configurable"],
  ["integrations.gsc", false, false, true, true, true],
  ["optimizer.enabled", false, "unlimited", true, true, true],
  ["aux.scheduled_audits", false, "1_per_project_per_month", "1_per_project_per_month", "1_per_project_per_month_plus_post_fix", "configurable"],
  ["api.keys_max", 0, 0, 0, 3, "uncapped"],
  ["sso.oidc", false, false, false, false, true],
  ["scim.provisioning", false, false, false, false, true],
  ["audit_log.export", false, false, false, true, true],
  ["drift_sampling.enabled", false, false, false, "le_20_prompts", true],
  ["retention.raw_captures_days", 30, 90, 180, 395, 1095],
  ["retention.rollups_days", null, 395, 730, 1095, "unlimited"],
  ["residency.region_choice", "us-east-1", "us-east-1", "us-east-1", "us_or_eu", "any_supported"],
  ["sla.uptime", null, null, 99.5, 99.9, 99.95],
  ["support.response_target_hours", "community", 48, 24, "8_business_hours", "1_24_7"],
  ["fair_use.captures_per_cycle", 40, 1200, 6000, 22000, "negotiated"],
  ["no_shared_cache", false, false, false, false, "optional"],
  ["integrations.slack", null, null, null, null, null],
  ["integrations.mcp", null, null, null, null, null],
  ["integrations.cms_connections_max", null, null, null, null, null],
  ["exports.bi_ports", null, null, null, null, null],
  ["sso.saml", null, null, null, null, null],
] as const satisfies ReadonlyArray<readonly [Key, V, V, V, V, V]>;

const NOT_LIVE = new Set<string>(["integrations.slack", "integrations.mcp", "integrations.cms_connections_max", "exports.bi_ports", "sso.saml", "whitelabel.custom_domain"]);

// Compile-time completeness: every contract key has a row (a missing key fails typecheck).
type MissingKeys = Exclude<Key, (typeof MATRIX)[number][0]>;
const _complete: MissingKeys extends never ? true : MissingKeys = true;
void _complete;

export function resolveEntitlements(tier: Tier): Entitlements["entitlements"] {
  const i = TIERS.indexOf(tier) + 1;
  return Object.fromEntries(
    MATRIX.map((row) => [row[0], { value: row[i] as V, live: !NOT_LIVE.has(row[0]), source: "plan" as const, plan_value: row[i] as V }]),
  ) as Entitlements["entitlements"];
}

export function planValue(tier: Tier, key: string): V {
  const row = (MATRIX as ReadonlyArray<readonly [string, V, V, V, V, V]>).find((r) => r[0] === key);
  return row ? (row[TIERS.indexOf(tier) + 1] as V) : null;
}


export type EntitlementValue = V;

/** The lowest plan whose value for `key` satisfies `ok` — for disabled-with-reason gates (NFR-UI-10). */
export function minPlanFor(key: string, ok: (v: V) => boolean): Tier | null {
  return TIERS.find((t) => ok(planValue(t, key))) ?? null;
}
