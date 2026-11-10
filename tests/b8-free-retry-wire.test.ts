import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-195 AC4: the free retry is a typed POST /v1/projects/{id}/runs/retry (operationId retryRun) with an Idempotency-Key, an empty body, and no confirmed-credits header (it is free). */
type Call = { method: string; path: string; init?: { body?: unknown; headers?: Record<string, string>; params?: unknown } };
const calls: Call[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  return { ...real, client: async () => ({ POST: async (path: string, init?: Call["init"]) => (calls.push({ method: "POST", path, init }), { data: { data: { run_id: "r1" } }, response: new Response(null, { status: 202 }) }) }) };
});
import * as tracking from "@/lib/api/tracking";

beforeEach(() => void (calls.length = 0));

describe("STORY-195 AC4: retryFirstRun wire", () => {
  it("is POST /v1/projects/{id}/runs/retry with an empty body and an Idempotency-Key, and charges nothing", async () => {
    const r = await tracking.retryFirstRun("p1");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/projects/{id}/runs/retry", init: { body: {}, params: { path: { id: "p1" } } } });
    expect(calls[0]!.init!.headers!["Idempotency-Key"]).toMatch(/^run-retry-/);
    expect(Object.keys(calls[0]!.init!.headers!).map((h) => h.toLowerCase())).not.toContain("x-nominara-confirmed-credits");
    expect(r.ok).toBe(true);
  });
  it("sends a fresh key per call", async () => {
    await tracking.retryFirstRun("p1");
    await tracking.retryFirstRun("p1");
    expect(calls[0]!.init!.headers!["Idempotency-Key"]).not.toBe(calls[1]!.init!.headers!["Idempotency-Key"]);
  });
});
