// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";
import { state } from "@/lib/demo/state";

/** STORY-184: the demo backend serves the three plan-change routes and `pending_plan_change`, or the plan page breaks in demo. */
const BASE = "http://demo.nominara.internal";
async function call(method: string, path: string, cookie: string, body?: unknown) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { status: res.status, json: await res.json() };
}
async function signIn() {
  const res = await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
  return res.headers.get("set-cookie")!.split(";")[0]!;
}
const ws = () => state().workspaces.get(DEMO_WORKSPACE_ID)!;
const CHANGE = "/v1/billing/subscription/change";

afterEach(async () => {
  // The demo state is process-wide: leave the seed as found.
  const cookie = await signIn();
  await call("DELETE", CHANGE, cookie);
  ws().plan = "business";
  state().planChanges.delete(DEMO_WORKSPACE_ID);
  (ws() as { planChange?: unknown }).planChange = null;
});

describe("STORY-184 demo backend", () => {
  it("serves the subscription with provider stripe and no pending change", async () => {
    const cookie = await signIn();
    const { json } = await call("GET", "/v1/billing/subscription", cookie);
    expect(json.data).toMatchObject({ plan_key: "business", provider: "stripe", status: "active", pending_plan_change: null });
  });

  it("downgrade within limits (seed: Business, 3 projects -> Growth): preview charges nothing, change is 202, shows pending, refuses a second change, and cancels", async () => {
    const cookie = await signIn();
    expect(ws().plan).toBe("business");
    const p = await call("POST", `${CHANGE}/preview`, cookie, { plan_key: "growth" });
    expect(p.json.data).toMatchObject({ direction: "downgrade", effective: "period_end", amount_due_now: "0.00", quote: null, purchased_credits_kept: true, blocked_by: null });
    expect(p.json.data.exceeds.some((x: { kind: string }) => x.kind === "structural")).toBe(false);
    expect((await call("POST", CHANGE, cookie, { plan_key: "growth" })).status).toBe(202);
    const sub = await call("GET", "/v1/billing/subscription", cookie);
    expect(sub.json.data.pending_plan_change).toMatchObject({ direction: "downgrade", target_plan_key: "growth" });
    expect((await call("POST", CHANGE, cookie, { plan_key: "starter" })).json.error.details).toMatchObject({ reason: "plan_change_pending" });
    expect((await call("DELETE", CHANGE, cookie)).json.data).toMatchObject({ status: "cancelled", target_plan_key: "growth" });
    expect((await call("DELETE", CHANGE, cookie)).json.error.details).toMatchObject({ reason: "plan_change_not_pending" });
  });

  it("STORY-077: projects over the target (seed: 3 projects, 3 members -> Starter) are named as paused at the period end and do NOT block: the change is 202", async () => {
    const cookie = await signIn();
    const p = await call("POST", `${CHANGE}/preview`, cookie, { plan_key: "starter" });
    expect(p.json.data.exceeds).toContainEqual(expect.objectContaining({ kind: "structural", key: "projects.max", current: 3, excess: 2, effect: "paused_at_period_end" }));
    expect(p.json.data.blocked_by).toBeNull();
    expect((await call("POST", CHANGE, cookie, { plan_key: "starter" })).status).toBe(202);
  });

  it("STORY-077: a seats excess (must_reduce) still blocks, on the preview and on the change, with only the must_reduce entries in the refusal", async () => {
    const cookie = await signIn();
    ws().members.push({ userId: "u-extra", role: "viewer" });
    try {
      const p = await call("POST", `${CHANGE}/preview`, cookie, { plan_key: "starter" });
      expect(p.json.data.blocked_by).toBe("exceeds_limits");
      expect(p.json.data.exceeds).toContainEqual(expect.objectContaining({ kind: "structural", key: "seats.max", current: 4, excess: 1, effect: "must_reduce" }));
      const c = await call("POST", CHANGE, cookie, { plan_key: "starter" });
      expect(c.status).toBe(409);
      expect(c.json.error.details).toMatchObject({ reason: "downgrade_exceeds_limits" });
      expect(c.json.error.details.excess).toEqual([expect.objectContaining({ key: "seats.max", effect: "must_reduce" })]);
    } finally {
      ws().members.pop();
    }
  });

  it("upgrade: the quote is echoed; the same quote is accepted (202, pending upgrade, cancel refused), a different amount is quote_changed, and no quote is a 400", async () => {
    const cookie = await signIn();
    ws().plan = "growth";
    const p = await call("POST", `${CHANGE}/preview`, cookie, { plan_key: "business" });
    const quote = p.json.data.quote;
    expect(p.json.data).toMatchObject({ direction: "upgrade", effective: "immediate", amount_due_now: quote.amount_due_now });
    expect((await call("POST", CHANGE, cookie, { plan_key: "business" })).status).toBe(400);
    const stale = await call("POST", CHANGE, cookie, { plan_key: "business", quote: { ...quote, amount_due_now: "0.01" } });
    expect(stale.status).toBe(409);
    expect(stale.json.error.details).toMatchObject({ reason: "quote_changed" });
    expect((await call("GET", "/v1/billing/subscription", cookie)).json.data.pending_plan_change).toBeNull();
    const ok = await call("POST", CHANGE, cookie, { plan_key: "business", quote });
    expect(ok.status).toBe(202);
    expect(ok.json.data).toMatchObject({ status: "pending", direction: "upgrade", target_plan_key: "business" });
    expect((await call("GET", "/v1/billing/subscription", cookie)).json.data.pending_plan_change).toMatchObject({ direction: "upgrade", target_plan_key: "business" });
    // An upgrade that is being charged cannot be cancelled: the API answers plan_change_pending, not "not pending".
    expect((await call("DELETE", CHANGE, cookie)).json.error.details).toMatchObject({ reason: "plan_change_pending" });
  });

  it("Free is a cancellation, not a plan change; the current plan is a validation error", async () => {
    const cookie = await signIn();
    expect((await call("POST", CHANGE, cookie, { plan_key: "free" })).json.error.details).toMatchObject({ reason: "cancel_in_portal" });
    expect((await call("POST", CHANGE, cookie, { plan_key: "business" })).status).toBe(400);
  });
});
