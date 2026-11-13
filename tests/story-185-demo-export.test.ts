// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, PURGE_EMAIL, PURGE_WORKSPACE_ID } from "@/lib/demo/seed";
import { state } from "@/lib/demo/state";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, status: res.status, json: await res.clone().json().catch(() => null) };
}
async function login(email: string) {
  const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, code: "12345678" }) }));
  return r.headers.get("set-cookie")!.split(";")[0]!;
}

describe("STORY-185: demo retention export", () => {
  it("STORY-185 AC-demo: available while the deferral is pending; POST needs a fresh step-up, then 202; the build advances requested, building, ready; the download answers", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const nw = await login(PURGE_EMAIL);
      const before = (await call("GET", "/v1/billing/retention-export", nw)).json.data;
      expect(before).toMatchObject({ available: true, export: null });

      for (const sess of state().sessions.values()) sess.strongAt = Date.now() - 60 * 60_000;
      const stale = await call("POST", "/v1/billing/retention-export", nw, {});
      expect(stale.status).toBe(401);
      expect(stale.json.error).toMatchObject({ code: "step_up_required", details: { methods: ["webauthn", "email_otp"] } });

      for (const sess of state().sessions.values()) sess.strongAt = Date.now();
      const made = await call("POST", "/v1/billing/retention-export", nw, {});
      expect(made.status).toBe(202);
      expect(made.json.data).toMatchObject({ status: "requested", download_url: null, coverage: null });
      const again = await call("POST", "/v1/billing/retention-export", nw, {});
      expect(again.json.data.id).toBe(made.json.data.id); // one in flight: answered as it is

      vi.setSystemTime(Date.now() + 2_500);
      expect((await call("GET", "/v1/billing/retention-export", nw)).json.data.export.status).toBe("building");
      vi.setSystemTime(Date.now() + 5_000);
      const ready = (await call("GET", "/v1/billing/retention-export", nw)).json.data.export;
      expect(ready.status).toBe("ready");
      expect(ready.coverage.complete).toBe(true);
      expect(ready.coverage.projects.map((p: { name: string }) => p.name)).toEqual(expect.arrayContaining(["Northwind Analytics", "Northwind Docs"]));
      expect(ready.download_url).toContain(`/api/retention-export/${ready.id}/download`);

      expect((await call("GET", `/v1/billing/retention-export/${ready.id}/download`, nw)).status).toBe(200);
      expect((await call("GET", "/v1/billing/retention-export/not-mine/download", nw)).status).toBe(404);
    } finally {
      vi.useRealTimers();
    }
  });

  it("STORY-185 AC-demo-precondition: a workspace with no pending deferral is not available and POST is precondition_unmet", async () => {
    const apex = await login(DEMO_EMAIL);
    expect((await call("GET", "/v1/billing/retention-export", apex)).json.data).toMatchObject({ available: false, purge_not_before: null, export: null });
    const r = await call("POST", "/v1/billing/retention-export", apex, {});
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("precondition_unmet");
  });

  it("STORY-185 AC-demo-superseded: an export built for an earlier date is superseded, not ready, and a new request replaces it", async () => {
    const nw = await login(PURGE_EMAIL);
    const ws = state().workspaces.get(PURGE_WORKSPACE_ID)!;
    for (const sess of state().sessions.values()) sess.strongAt = Date.now();
    ws.retentionDeferral = { ...ws.retentionDeferral!, notBefore: new Date(Date.parse(ws.retentionDeferral!.notBefore) + 86_400_000).toISOString() };
    (ws as unknown as { retentionExport: unknown }).retentionExport = { id: "old", requestedAt: Date.now() - 60_000, notBefore: new Date(Date.parse(ws.retentionDeferral.notBefore) - 86_400_000).toISOString() };
    const cur = (await call("GET", "/v1/billing/retention-export", nw)).json.data.export;
    expect(cur).toMatchObject({ status: "superseded", download_url: null, coverage: null });
    const fresh = await call("POST", "/v1/billing/retention-export", nw, {});
    expect(fresh.json.data.id).not.toBe("old");
    expect(fresh.json.data.status).toBe("requested");
  });
});
