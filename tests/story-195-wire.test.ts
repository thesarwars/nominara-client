import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-195 (decision 87): the pre-creation URL fingerprint is a typed POST /v1/projects/fingerprint, never pending(). Shape read from contracts/projects/fingerprint.schema.ts. */
type Call = { method: string; path: string; init?: { body?: unknown } };
const calls: Call[] = [];
let data: unknown = {};
const rec = (method: string) => async (path: string, init?: Call["init"]) => {
  calls.push({ method, path, init });
  return { data: { data }, response: new Response(null, { status: 200 }) };
};
const pendingCalls: string[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  return {
    ...real,
    client: async () => ({ GET: rec("GET"), POST: rec("POST") }),
    pending: async (method: string, path: string) => {
      pendingCalls.push(`${method} ${path}`);
      return { ok: true, data: null, wallet: null };
    },
  };
});

import * as projects from "@/lib/api/projects";

beforeEach(() => {
  calls.length = 0;
  pendingCalls.length = 0;
});

describe("STORY-195 fingerprint wire", () => {
  it("STORY-195 (87): fingerprintUrl is a typed POST /v1/projects/fingerprint carrying root_url, and returns the served shape", async () => {
    data = { root_url: "https://acme.test", status: "complete", reason: null, category: { value: "crm", confidence: 0.82 }, verticals: [], platform: { value: "wordpress", confidence: 0.9 }, not_derived: ["verticals"], duration_ms: 1200, credits_charged: 0 };
    const r = await projects.fingerprintUrl("https://acme.test");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/projects/fingerprint", init: { body: { root_url: "https://acme.test" } } });
    expect(pendingCalls).toEqual([]);
    expect(r).toMatchObject({ ok: true, data: { status: "complete", category: { value: "crm" }, platform: { value: "wordpress" } } });
  });
});
