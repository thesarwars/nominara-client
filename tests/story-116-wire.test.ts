import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-116: the attribution wrappers go through the generated client, never pending(), with the contract's shapes. */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string>; query?: Record<string, string> }; body?: unknown } };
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
    client: async () => ({ GET: rec("GET"), POST: rec("POST"), DELETE: rec("DELETE") }),
    pending: async (method: string, path: string) => {
      pendingCalls.push(`${method} ${path}`);
      return { ok: true, data: null, wallet: null };
    },
  };
});

import * as attribution from "@/lib/api/attribution";

beforeEach(() => {
  calls.length = 0;
  pendingCalls.length = 0;
});

describe("STORY-116 wire", () => {
  it("STORY-116 AC U1: the config is a typed GET /v1/projects/{id}/attribution/config", async () => {
    await attribution.getAttributionConfig("p1");
    expect(calls).toEqual([{ method: "GET", path: "/v1/projects/{id}/attribution/config", init: { params: { path: { id: "p1" }, query: undefined } } }]);
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-116 AC U2: setting up posts the script method with the allowed origins the operator gave, and nothing else", async () => {
    await attribution.enableAttribution("p1", ["https://acme.com"]);
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/projects/{id}/attribution/config", init: { body: { method: "script", allowed_origins: ["https://acme.com"] } } });
    expect(Object.keys((calls[0]!.init!.body as object)).sort()).toEqual(["allowed_origins", "method"]);
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-116 AC F1: the report is a typed GET with the timeframe as the query", async () => {
    await attribution.getAttribution("p1", "90d");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/projects/{id}/attribution", init: { params: { path: { id: "p1" }, query: { timeframe: "90d" } } } });
    expect(pendingCalls).toEqual([]);
  });
});
