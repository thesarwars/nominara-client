import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-083 AC5 (decision 82): URL mode is a typed POST /v1/tools/schema-builder/url with an Idempotency-Key. Shape read from contracts/tools/schema-builder-url.schema.ts. */
type Call = { method: string; path: string; init?: { body?: unknown; headers?: Record<string, string> } };
const calls: Call[] = [];
let data: unknown = {};
const rec = (method: string) => async (path: string, init?: Call["init"]) => {
  calls.push({ method, path, init });
  return { data: { data }, response: new Response(null, { status: 202 }) };
};
vi.mock("@/lib/api/transport", async (orig) => ({ ...(await orig<typeof import("@/lib/api/transport")>()), client: async () => ({ POST: rec("POST") }) }));

import * as tools from "@/lib/api/tools";

beforeEach(() => {
  calls.length = 0;
});

describe("STORY-083 URL mode wire", () => {
  it("STORY-083 AC5 (82): startSchemaBuilderUrlCheck is a typed POST carrying only the url and the caller's Idempotency-Key", async () => {
    data = { tool_run_id: "11111111-1111-4111-8111-111111111111", tool_key: "schema_builder", mode: "check", source: "url", status: "running", credits_charged: 0, poll: "/v1/tools/runs/11111111-1111-4111-8111-111111111111" };
    const r = await tools.startSchemaBuilderUrlCheck("https://acme.test/pricing", "schema-url-k1");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/tools/schema-builder/url", init: { body: { url: "https://acme.test/pricing" }, headers: { "Idempotency-Key": "schema-url-k1" } } });
    expect(Object.keys(calls[0]!.init!.body as object)).toEqual(["url"]);
    expect(r).toMatchObject({ ok: true, data: { status: "running", credits_charged: 0 } });
  });
});
