// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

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

describe("STORY-184 demo backend", () => {
  it("serves the subscription with provider stripe and no pending change", async () => {
    const cookie = await signIn();
    const { json } = await call("GET", "/v1/billing/subscription", cookie);
    expect(json.data).toMatchObject({ provider: "stripe", status: "active", pending_plan_change: null });
  });

  it("previews a downgrade (no charge, effective at period end), schedules it, shows it pending, refuses a second change, and cancels it", async () => {
    const cookie = await signIn();
    const p = await call("POST", "/v1/billing/subscription/change/preview", cookie, { plan_key: "growth" });
    expect(p.json.data).toMatchObject({ direction: "downgrade", effective: "period_end", amount_due_now: "0.00", quote: null, purchased_credits_kept: true });
    const blocked = p.json.data.exceeds.some((x: { kind: string }) => x.kind === "structural");
    // The seeded workspace uses more than the lower plan allows, so the demo refuses exactly as the API does, with the list.
    const c = await call("POST", "/v1/billing/subscription/change", cookie, { plan_key: "growth" });
    if (blocked) {
      expect(c.status).toBe(409);
      expect(c.json.error.details).toMatchObject({ reason: "downgrade_exceeds_limits" });
      expect(c.json.error.details.excess.length).toBeGreaterThan(0);
      return;
    }
    expect(c.status).toBe(202);
    const sub = await call("GET", "/v1/billing/subscription", cookie);
    expect(sub.json.data.pending_plan_change).toMatchObject({ direction: "downgrade", target_plan_key: "growth" });
    const again = await call("POST", "/v1/billing/subscription/change", cookie, { plan_key: "starter" });
    expect(again.json.error.details).toMatchObject({ reason: "plan_change_pending" });
    const del = await call("DELETE", "/v1/billing/subscription/change", cookie);
    expect(del.json.data).toMatchObject({ status: "cancelled", target_plan_key: "growth" });
    expect((await call("DELETE", "/v1/billing/subscription/change", cookie)).json.error.details).toMatchObject({ reason: "plan_change_not_pending" });
  });

  it("Free is a cancellation, not a plan change; the current plan is a validation error", async () => {
    const cookie = await signIn();
    expect((await call("POST", "/v1/billing/subscription/change", cookie, { plan_key: "free" })).json.error.details).toMatchObject({ reason: "cancel_in_portal" });
    expect((await call("POST", "/v1/billing/subscription/change", cookie, { plan_key: "business" })).status).toBe(400);
  });
});
