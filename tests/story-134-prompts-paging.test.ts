// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// STORY-134 (client half): GET /v1/projects/{id}/prompts is cursor-paginated. listPrompts follows
// pagination.cursor_next like the other fetch-all lists, so a project over one page is read whole instead of being
// silently cut at 200. Against an API that returns no cursor (today) it is a single request.
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-12T00:00:00Z" };
const seen: string[] = [];
const queue: unknown[] = [];
let fallback: unknown = null;

beforeEach(() => {
  seen.length = 0;
  queue.length = 0;
  fallback = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const u = new URL(req.url);
      seen.push(`${req.method} ${u.pathname}${u.search}`);
      return new Response(JSON.stringify(queue.shift() ?? fallback), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  vi.resetModules();
});

const summary = { active: 3, paused: 0, archived: 0, cap: 500 };
const page = (ids: string[], next: string | null, withPagination = true) => ({
  data: { prompts: ids.map((id) => ({ id })), summary },
  ...(withPagination ? { pagination: { cursor_next: next, has_more: next !== null, limit: 200 } } : {}),
  meta,
});

describe("STORY-134 client: listPrompts reads every page", () => {
  it("STORY-134 AC1: follows cursor_next until the last page and concatenates prompts in order", async () => {
    const { listPrompts } = await import("@/lib/api/prompts");
    queue.push(page(["a", "b"], "c2"), page(["c"], null));
    const r = await listPrompts("p1");
    expect(seen).toEqual(["GET /v1/projects/p1/prompts?limit=200", "GET /v1/projects/p1/prompts?limit=200&cursor=c2"]);
    expect(r.ok && r.data.prompts.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(r.ok && r.data.summary).toEqual(summary);
  });

  it("STORY-134 AC1: an API that returns no cursor is a single request (works against today's API)", async () => {
    const { listPrompts } = await import("@/lib/api/prompts");
    queue.push(page(["a"], null, false));
    const r = await listPrompts("p1");
    expect(seen).toHaveLength(1);
    expect(r.ok && r.data.prompts).toHaveLength(1);
  });

  it("STORY-134 AC1: a failing later page is the error, not a silently shorter list", async () => {
    const { listPrompts } = await import("@/lib/api/prompts");
    queue.push(page(["a"], "c2"), { error: { code: "internal_error", message: "x", request_id: "r" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => (queue.length === 1 ? new Response(JSON.stringify(queue.shift()), { status: 200 }) : new Response(JSON.stringify(queue.shift()), { status: 500 }))),
    );
    const r = await listPrompts("p1");
    expect(r.ok).toBe(false);
  });

  it("STORY-134 AC1: a cursor that never ends stops at the page bound with an error", async () => {
    const { listPrompts } = await import("@/lib/api/prompts");
    const { MAX_PAGES } = await import("@/lib/api/paging");
    fallback = page(["x"], "again");
    const r = await listPrompts("p1");
    expect(r.ok).toBe(false);
    expect(seen).toHaveLength(MAX_PAGES);
  });
});
