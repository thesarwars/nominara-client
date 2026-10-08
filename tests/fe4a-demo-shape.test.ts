// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/** Lane fe-4a: the demo backend answers the served shapes, so demo and api mode share one code path. */
async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
}
async function login() {
  const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
  return r.headers.get("set-cookie")!.split(";")[0]!;
}

describe("NEW-A-1 fe-4a: demo goals follow the served contract", () => {
  it("NEW-A-1 fe-4a: a goal is created with kind and target, the server captures the baseline, and progress is null (never 0) until the sample suffices", async () => {
    const cookie = await login();
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const bad = await call("POST", `/v1/projects/${hub.id}/goals`, cookie, { title: "x", kind: "citation_presence", target: { metric: "visibility_score", target_value: 50 } });
    expect(bad.status).toBe(400);
    const noCluster = await call("POST", `/v1/projects/${hub.id}/goals`, cookie, { title: "x", kind: "topic_authority", target: { metric: "visibility_score", target_value: 50 } });
    expect(noCluster.status).toBe(400);
    const made = await call("POST", `/v1/projects/${hub.id}/goals`, cookie, { title: "Overall", kind: "engine_score", target: { metric: "visibility_score", target_value: 70 } });
    expect(made.status).toBe(201);
    expect(made.json.data).toMatchObject({ kind: "engine_score", status: "active", sample_state: "insufficient", progress_pct: null, target_date: null });
    expect(made.json.data.baseline).not.toBeNull();
    const listed = (await call("GET", `/v1/projects/${hub.id}/goals`, cookie)).json.data;
    expect(listed.map((g: { id: string }) => g.id)).toContain(made.json.data.id);
  });
});

describe("NEW-A-1 fe-4a: demo billing follows the served contract", () => {
  it("NEW-A-1 fe-4a: add-on quantity is a desired total (a lower total is a 409, removal is DELETE), answers 202 pending, and only held add-ons are listed", async () => {
    const cookie = await login();
    expect((await call("GET", "/v1/billing/addons", cookie)).json.data).toEqual([]);
    const a = await call("POST", "/v1/billing/addons", cookie, { kind: "extra_project", quantity: 2 });
    expect(a.status).toBe(202);
    expect(a.json.data).toMatchObject({ kind: "extra_project", status: "pending", quantity_requested: 2 });
    expect((await call("POST", "/v1/billing/addons", cookie, { kind: "extra_project", quantity: 1 })).status).toBe(409);
    expect((await call("POST", "/v1/billing/addons", cookie, { kind: "extra_project", quantity: 2 })).status).toBe(202);
    const held = (await call("GET", "/v1/billing/addons", cookie)).json.data;
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ kind: "extra_project", quantity: 2, active_until: null });
    const removed = await call("DELETE", "/v1/billing/addons/extra_project", cookie);
    expect(removed.status).toBe(202);
    expect(removed.json.data).toMatchObject({ quantity_requested: 0, effective: "period_end" });
  });

  it("NEW-A-1 fe-4a: PUT auto-top-up answers the config with trigger_active, and GET wallet reports the same auto_topup", async () => {
    const cookie = await login();
    const put = await call("PUT", "/v1/billing/wallet/auto-topup", cookie, { enabled: true, pack_key: "starter_vault", threshold: 100, max_per_cycle: 2 });
    expect(put.status).toBe(200);
    const w = (await call("GET", "/v1/billing/wallet", cookie)).json.data;
    expect(w.auto_topup).toEqual(put.json.data);
    expect(put.json.data).toMatchObject({ enabled: true, trigger_active: false, used_this_cycle: 0 });
    expect((await call("GET", "/v1/billing/wallet/auto-topup", cookie)).status).toBe(404);
  });

  it("NEW-A-1 fe-4a: invoices carry period_start/period_end/total/currency and usage carries period_start", async () => {
    const cookie = await login();
    const inv = (await call("GET", "/v1/billing/invoices", cookie)).json.data[0];
    expect(inv).toMatchObject({ currency: "usd", status: "paid" });
    expect(typeof inv.period_start).toBe("string");
    expect(typeof inv.total).toBe("string");
    expect(typeof (await call("GET", "/v1/billing/usage", cookie)).json.data.period_start).toBe("string");
  });
});

describe("NEW-A-1 fe-4a: demo rendering quality follows the served contract", () => {
  it("NEW-A-1 fe-4a: unmeasured attributes are null coverage (never 0), rich engines are named, and the blend carries the per-engine set", async () => {
    const cookie = await login();
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const rq = (await call("GET", `/v1/projects/${hub.id}/rendering-quality`, cookie)).json.data;
    expect(rq.rich_rendering_engines).toEqual(["google_ai_mode"]);
    expect(rq.engines.length).toBeGreaterThan(0);
    const spec = rq.blended.attributes.find((a: { attribute: string }) => a.attribute === "spec");
    expect(spec.coverage).toBeNull();
  });
});
