// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";
import { state } from "@/lib/demo/state";

/** STORY-077 D2: the demo backend serves the keep-choice routes, or the banner's dialog breaks in demo. */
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
const KEEP = `${CHANGE}/keep`;

afterEach(async () => {
  const cookie = await signIn();
  await call("DELETE", CHANGE, cookie);
  ws().plan = "business";
  state().planChanges.delete(DEMO_WORKSPACE_ID);
  (ws() as { planChange?: unknown }).planChange = null;
});

describe("STORY-077 D2 demo backend · keep choice", () => {
  it("409 plan_change_not_pending with no downgrade scheduled", async () => {
    const cookie = await signIn();
    const r = await call("GET", KEEP, cookie);
    expect(r.status).toBe(409);
    expect(r.json.error.details).toMatchObject({ reason: "plan_change_not_pending" });
  });

  it("after a downgrade to Starter: the target's limits, every project, a default within the limits; a choice is recorded, one over the limits refused, and a cancel clears it", async () => {
    const cookie = await signIn();
    expect((await call("POST", CHANGE, cookie, { plan_key: "starter" })).status).toBe(202);
    const view = (await call("GET", KEEP, cookie)).json.data;
    // The demo has no archived or person-paused project, so every slot can be chosen.
    expect(view).toMatchObject({ target_plan_key: "starter", limits: { projects: 1, projects_keepable: 1 }, choice: null });
    expect(view.projects.length).toBeGreaterThan(1);
    expect(view.default.project_ids).toHaveLength(1);

    const second = view.projects[1];
    const put = await call("PUT", KEEP, cookie, { project_ids: [second.id], prompt_ids: [] });
    expect(put.status).toBe(200);
    expect(put.json.data.choice).toMatchObject({ project_ids: [second.id], prompt_ids: [] });

    const over = await call("PUT", KEEP, cookie, { project_ids: view.projects.slice(0, 2).map((p: { id: string }) => p.id), prompt_ids: [] });
    expect(over.status).toBe(400);
    expect(over.json.error.code).toBe("validation_failed");

    expect((await call("DELETE", CHANGE, cookie)).status).toBe(200);
    expect((await call("POST", CHANGE, cookie, { plan_key: "starter" })).status).toBe(202);
    expect((await call("GET", KEEP, cookie)).json.data.choice).toBeNull();
  });
});
