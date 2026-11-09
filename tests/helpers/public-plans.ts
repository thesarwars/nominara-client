import type { PublicPlans } from "@/lib/api/contract";
import fixture from "../fixtures/public-plans.json";

/** GET /v1/public/plans as the API serves it (the API's publicPlanFrom over its own seed). */
export const PUBLIC_PLANS = fixture as unknown as PublicPlans;
