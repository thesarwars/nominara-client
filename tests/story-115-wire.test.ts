import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-115 client side: the Search Console wrappers go through the generated client, never pending(), with the contract's shapes. */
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

import * as gsc from "@/lib/api/gsc";

beforeEach(() => {
  calls.length = 0;
  pendingCalls.length = 0;
});

describe("STORY-115 wire", () => {
  it("STORY-115 AC C1: connecting posts the project and the property to oauth/start and nothing else", async () => {
    await gsc.startGscOauth("p1", "sc-domain:acme.com");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/integrations/gsc/oauth/start", init: { body: { project_id: "p1", property_url: "sc-domain:acme.com" } } });
    expect(Object.keys(calls[0]!.init!.body as object).sort()).toEqual(["project_id", "property_url"]);
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-115 AC C7: the status is a typed GET by connection id", async () => {
    await gsc.getGscConnection("c1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/integrations/gsc/{id}", init: { params: { path: { id: "c1" } } } });
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-115 AC C6: disconnect is a typed DELETE by connection id", async () => {
    await gsc.disconnectGsc("c1");
    expect(calls[0]).toMatchObject({ method: "DELETE", path: "/v1/integrations/gsc/{id}", init: { params: { path: { id: "c1" } } } });
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-115 AC S2: a manual sync is a typed POST by connection id with no body", async () => {
    await gsc.syncGsc("c1");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/integrations/gsc/{id}/sync", init: { params: { path: { id: "c1" } } } });
    expect(calls[0]!.init!.body).toBeUndefined();
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-115 AC C7: the project's connection is a typed GET /v1/projects/{id}/gsc", async () => {
    await gsc.getProjectGscConnection("p1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/projects/{id}/gsc", init: { params: { path: { id: "p1" } } } });
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-115 AC X1: the correlation is a typed GET with the timeframe as the query", async () => {
    await gsc.getGscCorrelation("p1", "90d");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/projects/{id}/gsc/correlation", init: { params: { path: { id: "p1" }, query: { timeframe: "90d" } } } });
    expect(pendingCalls).toEqual([]);
  });
});
