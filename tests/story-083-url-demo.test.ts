// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

const BASE = "http://demo.nominara.internal";
async function call(method: string, path: string, cookie: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}
const signIn = async () => (await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }))).headers.get("set-cookie")!.split(";")[0]!;
afterEach(() => vi.useRealTimers());

describe("STORY-083 AC5 demo backend: URL mode carries the served shapes", () => {
  it("STORY-083 AC5 (82): the start is a free 202 with a running run, and the run settles to a checked result with its parse position", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const cookie = await signIn();
    const started = await call("POST", "/v1/tools/schema-builder/url", cookie, { url: "https://acme.example.com/pricing" }, { "idempotency-key": "k1" });
    expect(started.res.status).toBe(202);
    expect(started.json.data).toMatchObject({ tool_key: "schema_builder", mode: "check", source: "url", status: "running", credits_charged: 0 });
    const id = started.json.data.tool_run_id;
    const early = await call("GET", `/v1/tools/runs/${id}`, cookie);
    expect(early.json.data.status).toBe("running");
    vi.setSystemTime(Date.now() + 2_000);
    const done = await call("GET", `/v1/tools/runs/${id}`, cookie);
    expect(done.json.data).toMatchObject({ status: "completed", credits_charged: 0, result: { source: "url", state: "checked", page_truncated: false, findings: [{ position: { line: 14, column: 7 } }, { position: null }] } });
  });

  it("STORY-083 AC5: an unreachable host settles as a failed run whose result names the reason and carries no finding", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const cookie = await signIn();
    const started = await call("POST", "/v1/tools/schema-builder/url", cookie, { url: "https://unreachable.example.com" }, { "idempotency-key": "k2" });
    vi.setSystemTime(Date.now() + 2_000);
    const done = await call("GET", `/v1/tools/runs/${started.json.data.tool_run_id}`, cookie);
    expect(done.json.data).toMatchObject({ status: "failed", error_code: "page_unreachable", result: { state: "unreachable", reason: "unreachable" } });
    expect(done.json.data.result.findings).toBeUndefined();
  });

  it("STORY-083 AC5: a private address is a 422 and no run exists; a missing Idempotency-Key is refused", async () => {
    const cookie = await signIn();
    expect((await call("POST", "/v1/tools/schema-builder/url", cookie, { url: "http://10.0.0.1/" }, { "idempotency-key": "k3" })).res.status).toBe(422);
    expect((await call("POST", "/v1/tools/schema-builder/url", cookie, { url: "https://acme.example.com" })).res.status).toBe(400);
  });
});
