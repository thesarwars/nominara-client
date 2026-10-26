// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-034 (POST /v1/results/{id}/reparse) and STORY-181 (GET /v1/results/{id}/raw): the Live Answer
 * drawer's two stored-capture actions now go through the typed client. The API is observed through a
 * fetch spy, so a request cannot hide behind a mock of the wrapper.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-01T00:00:00Z" };
const seen: { method: string; path: string; redirect: string; headers: Headers }[] = [];
let reply: () => Response = () => new Response("{}", { status: 200 });
const fetchSpy = vi.fn(async (req: Request) => {
  seen.push({ method: req.method, path: new URL(req.url).pathname, redirect: req.redirect, headers: req.headers });
  return reply();
});
const problem = (status: number, code: string) => new Response(JSON.stringify({ type: "x", title: "t", status, detail: "d", error: { code, message: `${code} message`, request_id: "r" } }), { status, headers: { "content-type": "application/problem+json" } });

beforeEach(() => {
  seen.length = 0;
  fetchSpy.mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.resetModules();
});

const snap = { normalizer_version: "n1", scoring_version: "v2", brand_present: true, brand_rank_position: 2, share_of_voice: 0.4, sentiment_label: "positive", sentiment_score: 0.6, citation_count: 1, owned_citation_count: 0, entities: [] };

describe("STORY-034: re-parse a stored capture", () => {
  it("STORY-034-A: reparseResult POSTs /v1/results/{id}/reparse with an Idempotency-Key and returns the served diff (0 credits)", async () => {
    reply = () => new Response(JSON.stringify({ data: { result_id: "r1", scoring_version: "v2", changed: true, credits_charged: 0, before: snap, after: snap }, meta }), { status: 200, headers: { "content-type": "application/json" } });
    const { reparseResult } = await import("@/lib/api/prompts");
    const r = await reparseResult("r1");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "POST", path: "/v1/results/r1/reparse" });
    expect(seen[0]!.headers.get("idempotency-key")).toMatch(/^reparse-/);
    expect(r.ok && r.data).toMatchObject({ result_id: "r1", changed: true, credits_charged: 0, scoring_version: "v2" });
  });

  it("STORY-034-B: a non-owner/admin re-parse is the API's 403, surfaced as the problem and not as 'not available yet'", async () => {
    reply = () => problem(403, "forbidden");
    const { reparseResult } = await import("@/lib/api/prompts");
    const r = await reparseResult("r1");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.status).toBe(403);
    expect(!r.ok && r.error.code).toBe("forbidden");
    expect(!r.ok && r.error.details?.reason).not.toBe("not_available_yet");
  });
});

describe("STORY-181: the raw response download", () => {
  it("STORY-181-A: getRawUrl GETs /v1/results/{id}/raw with redirect 'manual' and returns the 302 Location as the URL", async () => {
    reply = () => new Response(JSON.stringify({ data: null, meta }), { status: 302, headers: { location: "https://store.test/raw/r1?sig=abc", "content-type": "application/json" } });
    const { getRawUrl } = await import("@/lib/api/prompts");
    const r = await getRawUrl("r1");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "GET", path: "/v1/results/r1/raw", redirect: "manual" });
    expect(r.ok && r.data.url).toBe("https://store.test/raw/r1?sig=abc");
  });

  it("STORY-181-B: a legacy row with no raw object is the API's 404, surfaced as the problem", async () => {
    reply = () => problem(404, "not_found");
    const { getRawUrl } = await import("@/lib/api/prompts");
    const r = await getRawUrl("r1");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.status).toBe(404);
    expect(!r.ok && r.error.details?.reason).not.toBe("not_available_yet");
  });

  it("STORY-181-C: a 302 with no Location is a failure, never an empty URL", async () => {
    reply = () => new Response(JSON.stringify({ data: null, meta }), { status: 302, headers: { "content-type": "application/json" } });
    const { getRawUrl } = await import("@/lib/api/prompts");
    const r = await getRawUrl("r1");
    expect(r.ok).toBe(false);
  });
});

describe("STORY-034/181: transport failures and the idempotency key", () => {
  it("STORY-034-C: a fetch that throws is 503 degraded for re-parse", async () => {
    reply = () => {
      throw new Error("network down");
    };
    const { reparseResult } = await import("@/lib/api/prompts");
    const r = await reparseResult("r1");
    expect(!r.ok && r.status).toBe(503);
    expect(!r.ok && r.error.code).toBe("degraded");
  });

  it("STORY-181-D: a fetch that throws is 503 degraded for raw", async () => {
    reply = () => {
      throw new Error("network down");
    };
    const { getRawUrl } = await import("@/lib/api/prompts");
    const r = await getRawUrl("r1");
    expect(!r.ok && r.status).toBe(503);
    expect(!r.ok && r.error.code).toBe("degraded");
  });

  it("STORY-034-D: two re-parse calls send two different Idempotency-Keys", async () => {
    reply = () => new Response(JSON.stringify({ data: { result_id: "r1", scoring_version: "v2", changed: false, credits_charged: 0, before: snap, after: snap }, meta }), { status: 200, headers: { "content-type": "application/json" } });
    const { reparseResult } = await import("@/lib/api/prompts");
    await reparseResult("r1");
    await reparseResult("r1");
    const keys = seen.map((s) => s.headers.get("idempotency-key"));
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });
});
