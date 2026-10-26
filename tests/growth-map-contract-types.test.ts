import type { paths } from "@nominara/client";
import { describe, expect, expectTypeOf, it } from "vitest";
import { GROWTH_MAP_TIMEFRAMES, type GrowthMapGranularity, type GrowthMapTimeframe } from "@/lib/api/contract";
import { GROWTH_MAP_GRANULARITY } from "@/lib/demo/data";

/**
 * STORY-066 review round 1 — the growth-map query's timeframes and granularities are READ FROM THE PUBLISHED CONTRACT
 * (`@nominara/client`, generated from the API's zod enum), not copied by hand. The type assertions are checked by
 * `pnpm typecheck`: a timeframe the API adds or drops fails the build here instead of drifting silently.
 */
type GrowthMapQuery = NonNullable<paths["/v1/projects/{id}/growth-map"]["get"]["parameters"]["query"]>;
type PublishedTimeframe = NonNullable<GrowthMapQuery["timeframe"]>;
type PublishedGranularity = NonNullable<GrowthMapQuery["granularity"]>;

describe("STORY-066 · the growth-map query lists come from the published contract", () => {
  it("the timeframe type, the timeframe list and the demo's granularity table are exactly the published timeframes", () => {
    expectTypeOf<GrowthMapTimeframe>().toEqualTypeOf<PublishedTimeframe>();
    expectTypeOf<(typeof GROWTH_MAP_TIMEFRAMES)[number]>().toEqualTypeOf<PublishedTimeframe>();
    expectTypeOf<keyof typeof GROWTH_MAP_GRANULARITY>().toEqualTypeOf<PublishedTimeframe>();
    expectTypeOf<GrowthMapGranularity>().toEqualTypeOf<PublishedGranularity>();
    expect([...GROWTH_MAP_TIMEFRAMES].sort()).toEqual(Object.keys(GROWTH_MAP_GRANULARITY).sort());
  });
});
