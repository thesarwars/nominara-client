// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, PURGE_EMAIL, PURGE_WORKSPACE_ID } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}) } }));
  return { status: res.status, json: await res.json() };
}
async function login(email: string) {
  const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, code: "12345678" }) }));
  return r.headers.get("set-cookie")!.split(";")[0]!;
}

describe("STORY-096 AC3: the demo serves a pending retention purge", () => {
  it("STORY-096 AC3-demo: the seeded Northwind workspace has retention_purge_not_before in the future and the per-project list; Apex has neither", async () => {
    const nw = await login(PURGE_EMAIL);
    const ws = await call("GET", `/v1/workspaces/${PURGE_WORKSPACE_ID}`, nw);
    expect(Date.parse(ws.json.data.retention_purge_not_before)).toBeGreaterThan(Date.now());
    const purge = await call("GET", "/v1/billing/retention-purge", nw);
    expect(purge.status).toBe(200);
    const d = purge.json.data;
    expect(d.purge_not_before).toBe(ws.json.data.retention_purge_not_before);
    expect(d.raw).toMatchObject({ from_days: 395, to_days: 90 });
    expect(d.rollups).toMatchObject({ from_days: 1095, to_days: 395 });
    expect(d.raw.total).toBe(d.raw.projects.reduce((a: number, p: { count: number }) => a + p.count, 0));
    expect(d.raw.projects.map((p: { name: string }) => p.name)).toEqual(expect.arrayContaining(["Northwind Analytics", "Northwind Docs", "Retired blog (deleted project)"]));

    const apex = await login(DEMO_EMAIL);
    const me = (await call("GET", "/v1/me", apex)).json.data;
    expect((await call("GET", `/v1/workspaces/${me.active_workspace_id}`, apex)).json.data.retention_purge_not_before).toBeNull();
    expect((await call("GET", "/v1/billing/retention-purge", apex)).json.data).toEqual({ purge_not_before: null, raw: null, rollups: null, attribution: null });
  });

  it("STORY-096 AC15-demo: GET /billing/usage carries both daily counters and the reset time; a paid plan's cap is null (no cap)", async () => {
    const apex = await login(DEMO_EMAIL);
    const u = (await call("GET", "/v1/billing/usage", apex)).json.data;
    expect(u.daily_lookups).toEqual({ used: 0, cap: null });
    expect(u.daily_nlp_parses).toEqual({ used: 0, cap: null });
    expect(Date.parse(u.daily_resets_at)).toBeGreaterThan(Date.now());
  });
});
