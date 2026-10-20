// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PATCH /v1/workspaces/{id} is refused without If-Match (428, "this endpoint requires an If-Match header carrying the
 * current ETag"). The settings screen can only send one if the GET's ETag survives the wrapper, so both halves are
 * pinned here: the ETag is read off the response, and the update echoes it as If-Match.
 */
type Init = { headers?: Record<string, string>; body?: unknown };
const calls: { method: string; init?: Init }[] = [];
let reply: { status: number; headers: Record<string, string>; data?: unknown; error?: unknown } = { status: 200, headers: {} };
function handler(method: string) {
  return vi.fn(async (_path: string, init?: Init) => {
    calls.push({ method, init });
    return { data: reply.data, error: reply.error, response: new Response(null, { status: reply.status, headers: reply.headers }) };
  });
}
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ GET: handler("GET"), PATCH: handler("PATCH") }),
  params: (path: object) => ({ params: { path } }),
}));

import { getWorkspace, updateWorkspace } from "@/lib/api/settings";

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-20T00:00:00Z" };
const row = { id: "w1", name: "A", slug: "a", org_type: "in_house", region: "us-east-1", timezone: "UTC", plan_key: "free", entitlement_version: 1, status: "active", created_at: "x", updated_at: "x", deletion_scheduled_at: null };

beforeEach(() => {
  calls.length = 0;
});

describe("workspace settings: optimistic concurrency", () => {
  it("getWorkspace returns the response's ETag", async () => {
    reply = { status: 200, headers: { ETag: '"v7"' }, data: { data: row, meta } };
    const r = await getWorkspace("w1");
    expect(r.ok && r.etag).toBe('"v7"');
  });

  it("no ETag on the response leaves etag absent, never invented", async () => {
    reply = { status: 200, headers: {}, data: { data: row, meta } };
    const r = await getWorkspace("w1");
    expect(r.ok).toBe(true);
    expect(r.ok && "etag" in r).toBe(false);
  });

  it("updateWorkspace sends the ETag as If-Match and returns the new ETag", async () => {
    reply = { status: 200, headers: { ETag: '"v8"' }, data: { data: { ...row, timezone: "Asia/Dhaka" }, meta } };
    const r = await updateWorkspace("w1", { timezone: "Asia/Dhaka" }, '"v7"');
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", init: { headers: { "If-Match": '"v7"' }, body: { timezone: "Asia/Dhaka" } } });
    expect(r.ok && r.etag).toBe('"v8"');
  });

  it("a stale ETag comes back as a 409 conflict the screen can tell apart", async () => {
    reply = { status: 409, headers: {}, error: { error: { code: "conflict", message: "If-Match does not match", request_id: "r" } } };
    const r = await updateWorkspace("w1", { timezone: "Asia/Dhaka" }, '"v6"');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe("conflict");
  });
});
