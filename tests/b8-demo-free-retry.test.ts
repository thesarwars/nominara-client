// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_EMAIL } from "@/lib/demo/seed";

let demoFetch: typeof import("@/lib/demo/backend").demoFetch;

/** The demo backend mirrors POST /projects/{id}/runs/retry as the API serves it (STORY-195 AC4, decision 96b). A project on a `degraded.` domain has a first run that fails completely. */
async function call(method: string, path: string, cookie?: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}
const KEY = { "idempotency-key": "k1" };
let cookie: string;
beforeEach(async () => {
  // A fresh demo world and a fresh run ticker per test: the ticker is a module-level interval that a previous test's fake clock would have orphaned.
  delete (globalThis as { __nominaraDemo?: unknown }).__nominaraDemo;
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  demoFetch = (await import("@/lib/demo/backend")).demoFetch;
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
  cookie = res.headers.get("set-cookie")!.split(";")[0]!;
});
afterEach(() => vi.useRealTimers());
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
async function project(url: string) {
  const r = await call("POST", "/v1/projects", cookie, { root_url: url });
  expect(r.res.status).toBe(202);
  return r.json.data.project_id as string;
}
const reason = (r: { json: { error?: { code: string; details?: { reason?: string } } } }) => r.json.error?.details?.reason;

describe("STORY-195 AC4: the demo's free retry", () => {
  it("refuses while the first run is still going: 409 run_in_progress", async () => {
    const id = await project("https://degraded.example.com");
    const r = await call("POST", `/v1/projects/${id}/runs/retry`, cookie, {}, KEY);
    expect(r.res.status).toBe(409);
    expect(r.json.error.code).toBe("conflict");
    expect(reason(r)).toBe("run_in_progress");
  });

  it("a first run that fails completely is retried once, free: 202 with a new scheduled run, then retry_already_used", async () => {
    const id = await project("https://degraded.example.com");
    await tick(50_000);
    const r = await call("POST", `/v1/projects/${id}/runs/retry`, cookie, {}, KEY);
    expect(r.res.status).toBe(202);
    expect(r.json.data).toMatchObject({ project_id: id, trigger: "scheduled", status: "queued", charge: null });
    // Once, and the API checks that before whether anything is still running: a second ask is retry_already_used straight away.
    const again = await call("POST", `/v1/projects/${id}/runs/retry`, cookie, {}, KEY);
    expect(again.res.status).toBe(409);
    expect(reason(again)).toBe("retry_already_used");
  });

  it("a first run that completed is refused: 409 not_all_degraded", async () => {
    const id = await project("https://healthy.example.com");
    await tick(50_000);
    const r = await call("POST", `/v1/projects/${id}/runs/retry`, cookie, {}, KEY);
    expect(r.res.status).toBe(409);
    expect(reason(r)).toBe("not_all_degraded");
  });

  it("charges nothing: the wallet is as it was", async () => {
    const id = await project("https://degraded.example.com");
    await tick(50_000);
    const before = (await call("GET", "/v1/billing/wallet", cookie)).json.data.available;
    await call("POST", `/v1/projects/${id}/runs/retry`, cookie, {}, KEY);
    await tick(30_000);
    expect((await call("GET", "/v1/billing/wallet", cookie)).json.data.available).toBe(before);
  });
});
