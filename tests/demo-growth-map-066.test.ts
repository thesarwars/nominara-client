// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/**
 * STORY-066 — the demo backend serves the regenerated growth-map contract the way nominara-api does
 * (api/src/modules/analytics/growth-map.service.ts): §13's auto-selected granularity, weeks as the MEAN of daily
 * values, and a mismatched granularity refused rather than silently substituted.
 */
const BASE = "http://demo.nominara.internal";

async function call(path: string, cookie?: string) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { headers: cookie ? { cookie } : {} }));
  return { res, json: await res.json() };
}

async function hub(): Promise<{ cookie: string; id: string }> {
  const verify = await demoFetch(
    new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }),
  );
  const cookie = verify.headers.get("set-cookie")!.split(";")[0]!;
  const { json } = await call("/v1/projects", cookie);
  return { cookie, id: json.data.find((p: { slug: string }) => p.slug === "hubspot-crm").id };
}

type Point = { d: string; visibility_score: number | null };

describe("STORY-066 · demo growth map", () => {
  it("24h is served by the hour: 24 instants ending with the current hour", async () => {
    const { cookie, id } = await hub();
    const { json } = await call(`/v1/projects/${id}/growth-map?timeframe=24h`, cookie);
    expect(json.data.granularity).toBe("hour");
    const points: Point[] = json.data.series[0].points;
    expect(points).toHaveLength(24);
    for (const p of points) expect(p.d).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/);
    expect(json.data.annotations.scoring_version_changes).toEqual([]);
  });

  it("365d is served by the week, and each week is the MEAN of its daily values", async () => {
    const { cookie, id } = await hub();
    const { json: weekly } = await call(`/v1/projects/${id}/growth-map?timeframe=365d`, cookie);
    const { json: daily } = await call(`/v1/projects/${id}/growth-map?timeframe=7d`, cookie);
    expect(weekly.data.granularity).toBe("week");
    expect(daily.data.granularity).toBe("day");
    const lastWeek: Point = weekly.data.series[0].points.at(-1);
    const days: Point[] = daily.data.series[0].points;
    expect(lastWeek.d).toBe(days[0]!.d);
    const measured = days.map((p) => p.visibility_score).filter((v): v is number => v !== null);
    expect(lastWeek.visibility_score).toBeCloseTo(measured.reduce((a, b) => a + b, 0) / measured.length, 9);
  });

  it("180d is weekly too", async () => {
    const { cookie, id } = await hub();
    const { json } = await call(`/v1/projects/${id}/growth-map?timeframe=180d`, cookie);
    expect(json.data.granularity).toBe("week");
  });

  it("a granularity the timeframe does not select is a 400, never a silent substitution", async () => {
    const { cookie, id } = await hub();
    const { res, json } = await call(`/v1/projects/${id}/growth-map?timeframe=365d&granularity=day`, cookie);
    expect(res.status).toBe(400);
    expect(json.error.code).toBe("validation_failed");
  });
});
