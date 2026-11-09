// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { resolveEntitlements, TIERS } from "@/lib/plans/snapshot";
import { PUBLIC_PLANS } from "./helpers/public-plans";

/** Keys the API publishes nowhere, live or not (public-plans.schema.ts PUBLIC_PLANS_WITHHELD_KEYS). */
const WITHHELD = ["fair_use.captures_per_cycle", "deep_scan.credits"];

describe("STORY-103 AC8: the in-app snapshot and GET /v1/public/plans agree", () => {
  // The fixture is the API's own filter (publicPlanFrom) run over its own seed; refresh it with the client pin.
  it("AC8: the snapshot's live, published keys and values equal the API body, per plan", () => {
    for (const t of TIERS) {
      const published = PUBLIC_PLANS.plans.find((p) => p.key === t)!.entitlements;
      const snap = ((liveSnapshot()) as Record<string, Record<string, unknown>>)[t]!;
      expect(snap).toEqual(published);
    }
  });

  it("AC8: the demo backend serves the same body the API does, so demo and api mode render alike", async () => {
    const res = await demoFetch(new Request("http://demo.nominara.internal/v1/public/plans"));
    expect(res.status).toBe(200);
    const body = (await res.json()).data as typeof PUBLIC_PLANS;
    expect(body.plans).toEqual(PUBLIC_PLANS.plans);
    expect(Object.keys(body).sort()).toEqual(Object.keys(PUBLIC_PLANS).sort());
  });

  it("AC8: a withheld key is in neither body", () => {
    for (const p of PUBLIC_PLANS.plans) for (const k of WITHHELD) expect(Object.keys(p.entitlements)).not.toContain(k);
  });
});

function liveSnapshot() {
  return Object.fromEntries(
    TIERS.map((t) => [t, Object.fromEntries(Object.entries(resolveEntitlements(t)).filter(([k, e]) => e.live && !WITHHELD.includes(k)).map(([k, e]) => [k, e.value]))]),
  );
}
