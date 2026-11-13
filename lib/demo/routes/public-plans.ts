/** DEMO ONLY. STORY-103 AC8: GET /v1/public/plans, public (no session), built from the same snapshot the demo resolves entitlements from. */
import type { PublicPlans } from "@/lib/api/contract";
import { ENGINE_KEYS, ENGINE_LABEL } from "@/lib/engines";
import { cadenceRuns } from "../plans";
import { PLAN_NAME, resolveEntitlements, TIERS } from "@/lib/plans/snapshot";
import { json, type Route } from "../http";

/** Never published, live or not (the API's PUBLIC_PLANS_WITHHELD_KEYS). */
const WITHHELD = new Set(["fair_use.captures_per_cycle", "deep_scan.credits"]);

export const publicPlanRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/public\/plans$/,
    () => {
      const body: PublicPlans = {
        plans: TIERS.map((t, i) => ({
          key: t,
          display_name: PLAN_NAME[t],
          currency: "USD",
          sort_order: i,
          entitlements: Object.fromEntries(Object.entries(resolveEntitlements(t)).filter(([k, e]) => e.live && !WITHHELD.has(k)).map(([k, e]) => [k, e.value])),
        })),
        // STORY-096 AC19: `{ full, priority? }` per plan, runs per 30-day cycle. A plan that does not schedule the engine has no entry.
        engines: ENGINE_KEYS.map((engine_key) => ({
          engine_key,
          display_name: ENGINE_LABEL[engine_key],
          cadence_by_plan: Object.fromEntries(TIERS.flatMap((t) => (cadenceRuns(t, engine_key) === null ? [] : [[t, { full: cadenceRuns(t, engine_key)! }]]))),
        })),
        addons: { credit_packs: [], subscription: [] },
        generated_at: new Date().toISOString(),
      };
      return json(body);
    },
    { auth: false },
  ],
];
