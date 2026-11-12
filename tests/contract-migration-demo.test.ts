// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/**
 * NEW-A-1 checkpoint-2: the demo backend speaks the SERVED shapes for the fifteen migrated
 * endpoints, so the typed client reads the same fields in demo and api mode.
 */
const BASE = "http://demo.nominara.internal";
async function session() {
  const r = await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
  return r.headers.get("set-cookie")!.split(";")[0]!;
}
async function call(cookie: string, method: string, path: string, body?: unknown) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}
const keys = (o: object) => Object.keys(o).sort();

describe("NEW-A-1 demo conformance: served shapes", () => {
  it("NEW-A-1: methodology carries engine_data_sources", async () => {
    const c = await session();
    const { json: list } = await call(c, "GET", "/v1/projects");
    const { json } = await call(c, "GET", `/v1/projects/${list.data[0].id}/reports/methodology?timeframe=30d`);
    expect(keys(json.data)).toEqual(["data_through", "engine_data_sources", "engines", "live_capture_ratio", "note", "sample_size", "scoring_version", "timeframe", "weight_overrides"]);
    for (const e of json.data.engine_data_sources) expect(["live", "demo", "mixed", null]).toContain(e.data_source);
  });
  it("NEW-A-1: workspace detail carries status, updated_at and entitlement_version", async () => {
    const c = await session();
    const me = (await call(c, "GET", "/v1/me")).json.data;
    const { json } = await call(c, "GET", `/v1/workspaces/${me.active_workspace_id}`);
    for (const k of ["status", "updated_at", "entitlement_version"]) expect(json.data).toHaveProperty(k);
  });
  it("NEW-A-1: api keys use name/key_prefix/permissions/revoked_at; revoke returns the row with revoked_at; create needs a name (permissions default to read-only, trust/api-key.schema.ts)", async () => {
    const c = await session();
    const list = (await call(c, "GET", "/v1/api-keys")).json.data;
    expect(keys(list[0])).toEqual(["created_at", "created_by", "expires_at", "id", "key_prefix", "last_used_at", "name", "permissions", "project_scope", "revoked_at"]);
    const bad = await call(c, "POST", "/v1/api-keys", { permissions: ["project:read"] });
    expect(bad.res.status).toBe(400);
    const made = await call(c, "POST", "/v1/api-keys", { name: "CI", permissions: ["project:read"] });
    expect(made.res.status).toBe(201);
    expect(keys(made.json.data)).toEqual(["key", "secret"]);
    const revoked = await call(c, "DELETE", `/v1/api-keys/${made.json.data.key.id}`);
    expect(revoked.res.status).toBe(200);
    expect(revoked.json.data.revoked_at).not.toBeNull();
  });
  it("NEW-A-1: credit packs carry display_name and currency; purchase returns {purchase_id,status,checkout_url} and does NOT grant credits", async () => {
    const c = await session();
    const packs = (await call(c, "GET", "/v1/billing/credit-packs")).json.data;
    expect(keys(packs[0])).toEqual(["credits", "currency", "display_name", "key", "min_plan_key", "price_usd"]);
    const before = (await call(c, "GET", "/v1/billing/wallet")).res.headers.get("x-nominara-credits-available");
    const p = await call(c, "POST", `/v1/billing/credit-packs/${packs[0].key}/purchase`, {});
    expect(keys(p.json.data)).toEqual(["checkout_url", "purchase_id", "status"]);
    expect(p.json.data.status).toBe("pending");
    const after = (await call(c, "GET", "/v1/billing/wallet")).res.headers.get("x-nominara-credits-available");
    expect(after).toBe(before);
  });
  it("NEW-A-1: the demo's stand-in for Stripe's webhook settles the pack a moment later: balance up by the pack, one ledger purchase row", async () => {
    // The demo settles a purchase lazily on the next read, against Date.now() (lib/demo/http.ts startPurchase).
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      const c = await session();
      // A purchase left pending by an earlier case in this shared demo state settles on the next read; drain it so `before` is the balance with nothing pending.
      await vi.advanceTimersByTimeAsync(3000);
      await call(c, "GET", "/v1/billing/wallet");
      const before = Number((await call(c, "GET", "/v1/billing/wallet")).res.headers.get("x-nominara-credits-available"));
      const purchaseRows = async () => ((await call(c, "GET", "/v1/billing/wallet/ledger")).json.data as { entry_type: string; credits: number }[]).filter((e) => e.entry_type === "purchase");
      const rowsBefore = (await purchaseRows()).length;
      const packs = (await call(c, "GET", "/v1/billing/credit-packs")).json.data;
      await call(c, "POST", `/v1/billing/credit-packs/${packs[0].key}/purchase`, {});
      await vi.advanceTimersByTimeAsync(3000);
      const after = Number((await call(c, "GET", "/v1/billing/wallet")).res.headers.get("x-nominara-credits-available"));
      expect(after - before).toBe(packs[0].credits);
      const rows = await purchaseRows();
      expect(rows.length - rowsBefore).toBe(1);
      expect(rows.filter((e) => e.credits === packs[0].credits).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("NEW-A-1: tasks are the served row; PATCH takes assignee_id/due_at; complete returns {task,milestone,verification}", async () => {
    const c = await session();
    const { json: list } = await call(c, "GET", "/v1/projects");
    const pid = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm").id;
    const tasks = (await call(c, "GET", `/v1/projects/${pid}/tasks`)).json;
    expect(tasks.pagination).toMatchObject({ has_more: false });
    expect(keys(tasks.data[0])).toEqual(["affected_url", "assignee_id", "completed_at", "created_at", "description", "dismissed_reason", "due_at", "effort", "evidence", "goal_id", "id", "impact_score", "kind", "measured_impact", "origin", "patch", "playbook_slug", "priority", "project_id", "resurface_at", "review", "rule_code", "seeding", "severity", "short_ref", "source", "status", "title", "updated_at"]);
    const open = tasks.data.find((t: { status: string }) => t.status === "todo");
    const patched = await call(c, "PATCH", `/v1/tasks/${open.id}`, { status: "in_progress", due_at: "2026-12-01" });
    expect(patched.json.data.status).toBe("in_progress");
    expect(patched.json.data.due_at).toMatch(/^2026-12-01/);
    const done = await call(c, "POST", `/v1/tasks/${open.id}/complete`);
    expect(keys(done.json.data)).toEqual(["milestone", "task", "verification"]);
    expect(keys(done.json.data.verification)).toEqual(["at_14d", "at_48h"]);
    const ev = (await call(c, "GET", `/v1/tasks/${open.id}/events`)).json;
    expect(keys(ev.data[0])).toEqual(["actor", "comment_body", "event", "from_value", "id", "occurred_at", "payload", "task_id", "to_value"]);
    const cm = await call(c, "POST", `/v1/tasks/${open.id}/comments`, { body: "hi" });
    expect(cm.json.data).toMatchObject({ event: "commented", comment_body: "hi" });
  });
  it("NEW-A-1: command/parse takes {query} and answers the served shape", async () => {
    const c = await session();
    const { res, json } = await call(c, "POST", "/v1/command/parse", { query: "open plan" });
    expect(res.status).toBe(200);
    for (const k of ["parse_id", "resolved_by", "intent", "confidence", "slots", "candidates", "suggestions", "actions", "cost", "cached"]) expect(json.data).toHaveProperty(k);
    expect((await call(c, "POST", "/v1/command/parse", { text: "x" })).res.status).toBe(400);
  });
  it("NEW-A-1: access grants come in the list envelope with pagination", async () => {
    const c = await session();
    const { json } = await call(c, "GET", "/v1/trust/access-grants");
    expect(json.data).toEqual([]);
    expect(json.pagination).toMatchObject({ has_more: false, cursor_next: null });
  });
});
