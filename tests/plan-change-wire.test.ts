// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QUOTE, UPGRADE } from "./helpers/plan-change";

/**
 * STORY-184 (client half): the three plan-change routes and the subscription read go through the typed client. The API is
 * observed through a fetch spy, so a request cannot hide behind a mock of the wrapper.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-01T00:00:00Z" };
const seen: { method: string; path: string; body: unknown; headers: Headers }[] = [];
const queue: { status: number; body: unknown }[] = [];
const fetchSpy = vi.fn(async (req: Request) => {
  const text = req.method === "GET" ? "" : await req.text();
  seen.push({ method: req.method, path: new URL(req.url).pathname, body: text ? JSON.parse(text) : undefined, headers: req.headers });
  const r = queue.shift() ?? { status: 200, body: { data: {}, meta } };
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
});

beforeEach(() => {
  seen.length = 0;
  queue.length = 0;
  fetchSpy.mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.resetModules();
});
const last = () => seen[seen.length - 1]!;

describe("STORY-184 wire: the plan-change routes", () => {
  it("STORY-184 AC1: previewPlanChange POSTs {plan_key} to /billing/subscription/change/preview and nothing else", async () => {
    const { previewPlanChange } = await import("@/lib/api/settings");
    queue.push({ status: 200, body: { data: UPGRADE, meta } });
    const r = await previewPlanChange("business");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/billing/subscription/change/preview", body: { plan_key: "business" } });
    expect(r.ok && r.data.amount_due_now).toBe("81.25");
  });

  it("STORY-184 AC5: an upgrade echoes the preview's quote verbatim (same proration_date, same amount string)", async () => {
    const { changePlan } = await import("@/lib/api/settings");
    queue.push({ status: 202, body: { data: { status: "pending", direction: "upgrade", target_plan_key: "business", effective: "immediate", effective_at: null }, meta } });
    await changePlan("business", QUOTE, "plan-change-key-1");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/billing/subscription/change", body: { plan_key: "business", quote: QUOTE } });
  });

  it("STORY-184 AC7+AC11: a downgrade sends no quote and no interval", async () => {
    const { changePlan } = await import("@/lib/api/settings");
    await changePlan("starter", null, "plan-change-key-1");
    expect(last().body).toEqual({ plan_key: "starter" });
  });

  it("STORY-184 AC16: the idempotency key is the one the caller minted; a retry carries the SAME key (no per-call random key)", async () => {
    const { changePlan } = await import("@/lib/api/settings");
    queue.push({ status: 503, body: { type: "x", title: "x", status: 503, detail: "x", error: { code: "degraded", message: "down", request_id: "r" } } });
    const first = await changePlan("business", QUOTE, "plan-change-fixed");
    const retry = await changePlan("business", QUOTE, "plan-change-fixed");
    expect(first.ok).toBe(false);
    expect(retry.ok).toBe(true);
    expect(seen.map((s) => s.headers.get("idempotency-key"))).toEqual(["plan-change-fixed", "plan-change-fixed"]);
  });

  it("STORY-184 AC13: cancelPlanChange is DELETE /billing/subscription/change", async () => {
    const { cancelPlanChange } = await import("@/lib/api/settings");
    queue.push({ status: 200, body: { data: { status: "cancelled", target_plan_key: "starter" }, meta } });
    const r = await cancelPlanChange();
    expect(last()).toMatchObject({ method: "DELETE", path: "/v1/billing/subscription/change" });
    expect(r.ok && r.data.target_plan_key).toBe("starter");
  });

  it("STORY-184 AC17: getSubscription reads GET /billing/subscription and keeps pending_plan_change", async () => {
    const { getSubscription } = await import("@/lib/api/settings");
    queue.push({ status: 200, body: { data: { provider: "stripe", status: "active", plan_key: "growth", pending_plan_change: { direction: "downgrade", target_plan_key: "starter", effective_at: null } }, meta } });
    const r = await getSubscription();
    expect(last()).toMatchObject({ method: "GET", path: "/v1/billing/subscription" });
    expect(r.ok && r.data.pending_plan_change?.target_plan_key).toBe("starter");
  });

  it("STORY-184 AC9+AC12: a refusal keeps details.reason and details.excess for the caller", async () => {
    const { changePlan } = await import("@/lib/api/settings");
    queue.push({ status: 409, body: { type: "x", title: "x", status: 409, detail: "x", error: { code: "conflict", message: "over", details: { reason: "downgrade_exceeds_limits", excess: [{ kind: "structural", key: "projects.max", limit: 1, current: 3, excess: 2 }] }, request_id: "r" } } });
    const r = await changePlan("starter", null, "k");
    expect(!r.ok && r.status).toBe(409);
    expect(!r.ok && r.error.details).toMatchObject({ reason: "downgrade_exceeds_limits", excess: [{ key: "projects.max", excess: 2 }] });
  });
});
