// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";

const BASE = "http://demo.nominara.internal";

async function call(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await demoFetch(
    new Request(`${BASE}${path}`, {
      method,
      headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(opts.body ? { "content-type": "application/json" } : {}), ...opts.headers },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }),
  );
  const json = res.status === 204 ? null : await res.json();
  return { res, json };
}

async function signInDemo() {
  const { res } = await call("POST", "/v1/auth/otp/verify", { body: { email: DEMO_EMAIL, code: "12345678" } });
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

describe("demo backend follows api-specification.md", () => {
  it("rejects unauthenticated calls with the problem envelope", async () => {
    const { res, json } = await call("GET", "/v1/projects");
    expect(res.status).toBe(401);
    expect(json.error.code).toBe("unauthenticated");
  });

  it("OTP sign-in sets a session; every authenticated response carries wallet headers (NFR-API-12)", async () => {
    const cookie = await signInDemo();
    const { res, json } = await call("GET", "/v1/me", { cookie });
    expect(json.data.active_workspace_id).toBe(DEMO_WORKSPACE_ID);
    expect(res.headers.get("x-nominara-credits-available")).toBe("1462");
    expect(res.headers.get("x-nominara-plan")).toBe("business");
  });

  it("scorecards put per-engine first with the blend beside them, and suppress deltas below n=30", async () => {
    const cookie = await signInDemo();
    const { json: list } = await call("GET", "/v1/projects", { cookie });
    const hub = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const { json } = await call("GET", `/v1/projects/${hub.id}/scorecards?timeframe=30d`, { cookie });
    expect(json.data.engines).toHaveLength(6);
    expect(json.data.blended.engine_key).toBe("all");
    expect(json.data.blended.confidence).toBe("high");
    const zendesk = list.data.find((p: { slug: string }) => p.slug === "zendesk-service-hub");
    const { json: z } = await call("GET", `/v1/projects/${zendesk.id}/scorecards?timeframe=7d`, { cookie });
    for (const e of z.data.engines) {
      expect(e.measured_cells).toBeLessThan(30);
      expect(e.visibility_delta).toBeNull();
      expect(e.confidence).toBe("low");
    }
  });

  it("growth map: a day with no measurement is null, and every milestone with an impact carries the caveat", async () => {
    const cookie = await signInDemo();
    const { json: list } = await call("GET", "/v1/projects", { cookie });
    const hub = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const { json } = await call("GET", `/v1/projects/${hub.id}/growth-map?timeframe=90d&engines=gemini`, { cookie });
    expect(json.data.annotations.data_gaps[0].engines).toEqual(["gemini"]);
    const gapDay = json.data.annotations.data_gaps[0].from;
    const brand = json.data.series.find((s: { series_id: string }) => s.series_id === "brand");
    expect(brand.points.find((p: { d: string }) => p.d === gapDay).visibility_score).toBeNull();
    for (const m of json.data.milestones) if (m.measured_impact) expect(m.measured_impact.caveat).toMatch(/Observational/);
  });

  it("deep scan: requires the confirmed figure; a mismatch is 409 price_changed; a match reserves and starts", async () => {
    const cookie = await signInDemo();
    const { json: list } = await call("GET", "/v1/projects", { cookie });
    const hub = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const { json: est } = await call("POST", `/v1/projects/${hub.id}/runs/estimate`, { cookie, body: {} });
    expect(est.data.credits).toBe(500);
    expect(est.data.confirmation.required).toBe(true);
    const wrong = await call("POST", `/v1/projects/${hub.id}/runs`, { cookie, body: {}, headers: { "idempotency-key": "k1", "x-nominara-confirmed-credits": "400" } });
    expect(wrong.res.status).toBe(409);
    expect(wrong.json.error.code).toBe("price_changed");
    const ok = await call("POST", `/v1/projects/${hub.id}/runs`, { cookie, body: {}, headers: { "idempotency-key": "k2", "x-nominara-confirmed-credits": "500" } });
    expect(ok.res.status).toBe(202);
    expect(ok.json.data.status).toBe("queued");
    expect(ok.res.headers.get("x-nominara-credits-reserved")).toBe("500");
  });

  it("a new user owns no workspace; creating one starts on the free plan and a second is refused", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", { body: { email: `new-${Date.now()}@example.com`, code: "87654321" } });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const { json: wl } = await call("GET", "/v1/workspaces", { cookie });
    expect(wl.data).toEqual([]);
    const { res: created, json: ws } = await call("POST", "/v1/workspaces", { cookie, body: { name: "Acme", region: "us-east-1" } });
    expect(created.status).toBe(201);
    expect(ws.data.plan_key).toBe("free");
    const again = await call("POST", "/v1/workspaces", { cookie, body: { name: "Acme 2" } });
    expect(again.json.error.code).toBe("workspace_limit_reached");
  });

  it("a new project has no measurements yet: null values, never zero", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", { body: { email: `p-${Date.now()}@example.com`, code: "11112222" } });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const { json: ws } = await call("POST", "/v1/workspaces", { cookie, body: { name: "Beta" } });
    await call("POST", `/v1/workspaces/${ws.data.id}/switch`, { cookie });
    await call("POST", "/v1/billing/checkout-session", { cookie, body: { plan_key: "growth" } });
    // STORY-075a: the plan lands when the (simulated) webhook does, not at the checkout call.
    const real = Date.now;
    Date.now = () => real() + 5_000;
    try {
      await call("GET", "/v1/billing/entitlements", { cookie });
    } finally {
      Date.now = real;
    }
    const { res: pr, json: p } = await call("POST", "/v1/projects", { cookie, body: { root_url: "https://example.com" } });
    expect(pr.status).toBe(202);
    const { json: sc } = await call("GET", `/v1/projects/${p.data.project_id}/scorecards`, { cookie });
    expect(sc.data.blended.visibility_score).toBeNull();
    expect(sc.data.blended.metrics.sentiment_score).toBeNull();
    expect(sc.data.engines).toHaveLength(4);
  });
});

describe("STORY-075a: demo checkout does not mutate the plan synchronously", () => {
  it("STORY-075a: entitlement_version and plan_key change only after the simulated webhook settles", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", { body: { email: `d.${Date.now()}@x.test`, code: "12345678" } });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const { json: ws } = await call("POST", "/v1/workspaces", { cookie, body: { name: "Gamma" } });
    await call("POST", `/v1/workspaces/${ws.data.id}/switch`, { cookie });
    const before = (await call("GET", "/v1/billing/entitlements", { cookie })).json.data;
    const { json: c } = await call("POST", "/v1/billing/checkout-session", { cookie, body: { plan_key: "growth" } });
    expect(c.data.checkout_url).toBeTruthy();
    const during = (await call("GET", "/v1/billing/entitlements", { cookie })).json.data;
    expect(during.plan_key).toBe(before.plan_key);
    expect(during.entitlement_version).toBe(before.entitlement_version);
    const real = Date.now;
    Date.now = () => real() + 5_000;
    try {
      const after = (await call("GET", "/v1/billing/entitlements", { cookie })).json.data;
      expect(after.plan_key).toBe("growth");
      expect(after.entitlement_version).not.toBe(before.entitlement_version);
    } finally {
      Date.now = real;
    }
  });
});

describe("STORY-147-R: action-items follow actionItemListResponseSchema (FR-GD-02, NFR-API-03)", () => {
  it("FR-GD-02: ranks impact, then severity; pages by opaque cursor with the pagination envelope", async () => {
    const cookie = await signInDemo();
    const path = `/v1/workspaces/${DEMO_WORKSPACE_ID}/action-items`;
    const first = await call("GET", `${path}?limit=2`, { cookie });
    expect(first.json.data).toHaveLength(2);
    expect(first.json.pagination.limit).toBe(2);
    expect(first.json.pagination.has_more).toBe(true);
    const all = await call("GET", path, { cookie });
    expect(all.json.pagination.cursor_next).toBeNull();
    const impacts = all.json.data.map((i: { impact: number | null }) => i.impact ?? 0);
    expect(impacts).toEqual([...impacts].sort((a: number, b: number) => b - a));
    const second = await call("GET", `${path}?limit=2&cursor=${encodeURIComponent(first.json.pagination.cursor_next)}`, { cookie });
    expect(first.json.data.map((i: { id: string }) => i.id)).toEqual(all.json.data.slice(0, 2).map((i: { id: string }) => i.id));
    expect(second.json.data[0].id).toBe(all.json.data[2].id);
  });
});
