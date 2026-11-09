/** DEMO ONLY. STORY-103 AC8: GET /v1/public/plans, public (no session), built from the same snapshot the demo resolves entitlements from. */
import type { PublicPlans } from "@/lib/api/contract";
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
        engines: [],
        addons: { credit_packs: [], subscription: [] },
        generated_at: new Date().toISOString(),
      };
      return json(body);
    },
    { auth: false },
  ],
];
