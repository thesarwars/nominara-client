import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-192 client wire: the four alignment routes go through the generated client, never pending(), with the contract's shapes. */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string> }; body?: unknown; headers?: Record<string, string> } };
const calls: Call[] = [];
const reply = { data: { data: {} }, response: new Response(null, { status: 200 }) };
const rec = (method: string) => async (path: string, init?: Call["init"]) => {
  calls.push({ method, path, init });
  return reply;
};
const pendingCalls: string[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  return {
    ...real,
    client: async () => ({ GET: rec("GET"), POST: rec("POST"), PATCH: rec("PATCH") }),
    pending: async (method: string, path: string) => {
      pendingCalls.push(`${method} ${path}`);
      return { ok: true, data: null, wallet: null };
    },
  };
});

import * as geo from "@/lib/api/geo";

beforeEach(() => {
  calls.length = 0;
  pendingCalls.length = 0;
});

describe("STORY-192 wire", () => {
  it("STORY-192 AC2: opening posts project, URL and the prompt cluster, with an Idempotency-Key, and is typed", async () => {
    await geo.openAlignment("p1", "https://acme.com/pricing", "c1");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/geo/alignment", init: { body: { project_id: "p1", target_url: "https://acme.com/pricing", prompt_cluster_id: "c1" } } });
    expect(calls[0]!.init!.headers!["Idempotency-Key"]).toMatch(/^geo-alignment-/);
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-192 AC3: reading is a typed GET by session id", async () => {
    await geo.getAlignment("a1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/geo/alignment/{id}", init: { params: { path: { id: "a1" } } } });
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-192 AC4: the draft is a typed PATCH carrying only draft_content_md", async () => {
    await geo.recomputeAlignment("a1", "## Draft");
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/v1/geo/alignment/{id}", init: { params: { path: { id: "a1" } }, body: { draft_content_md: "## Draft" } } });
    expect(Object.keys(calls[0]!.init!.body as object)).toEqual(["draft_content_md"]);
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-192 AC5: the patch is a typed POST with an Idempotency-Key", async () => {
    await geo.createAlignmentPatch("a1");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/geo/alignment/{id}/patch", init: { params: { path: { id: "a1" } }, body: {} } });
    expect(calls[0]!.init!.headers!["Idempotency-Key"]).toMatch(/^geo-alignment-patch-/);
    expect(pendingCalls).toEqual([]);
  });
});
