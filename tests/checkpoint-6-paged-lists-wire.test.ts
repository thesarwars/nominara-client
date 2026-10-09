// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Checkpoint 6 (FE): brand themes, goals, scheduled reports, share links and share-link views are
 * cursor envelopes. Each wrapper reads `data[]` and follows `pagination.cursor_next`; the API is
 * observed through a fetch spy, so a request cannot hide behind a mock of the wrapper.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-09T00:00:00Z" };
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
      const body = queue.shift() ?? fallback;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  vi.resetModules();
});

const page = (data: unknown[], next: string | null) => ({ data, pagination: { cursor_next: next, has_more: next !== null, limit: 1 }, meta });
const twoPages = (a: unknown, b: unknown) => queue.push(page([a], "c2"), page([b], null));

describe("checkpoint-6 FE: every page of a fetch-all list is read", () => {
  it("NEW-E-7 FE: listThemes follows the cursor, so a theme on page 2 is not dropped", async () => {
    const { listThemes } = await import("@/lib/api/reports");
    twoPages({ theme_id: "t1", name: "A", is_default: false }, { theme_id: "t2", name: "B", is_default: true });
    const r = await listThemes();
    expect(seen).toEqual(["GET /v1/agency/theme", "GET /v1/agency/theme?cursor=c2"]);
    expect(r.ok && r.data.map((t) => t.theme_id)).toEqual(["t1", "t2"]);
  });

  it("NEW-B FE: listGoals follows the cursor, so a goal on page 2 is not dropped", async () => {
    const { listGoals } = await import("@/lib/api/tasks");
    twoPages({ id: "g1" }, { id: "g2" });
    const r = await listGoals("p1");
    expect(seen).toEqual(["GET /v1/projects/p1/goals", "GET /v1/projects/p1/goals?cursor=c2"]);
    expect(r.ok && r.data.map((g) => g.id)).toEqual(["g1", "g2"]);
  });

  it("NEW-E-7 FE: listSchedules follows the cursor, so a schedule on page 2 is not dropped", async () => {
    const { listSchedules } = await import("@/lib/api/reports");
    twoPages({ id: "s1" }, { id: "s2" });
    const r = await listSchedules();
    expect(seen).toEqual(["GET /v1/scheduled-reports", "GET /v1/scheduled-reports?cursor=c2"]);
    expect(r.ok && r.data.map((s) => s.id)).toEqual(["s1", "s2"]);
  });

  it("NEW-E-7 FE: listShareTokens follows the cursor, so a share link on page 2 is not dropped", async () => {
    const { listShareTokens } = await import("@/lib/api/reports");
    twoPages({ id: "k1" }, { id: "k2" });
    const r = await listShareTokens();
    expect(seen).toEqual(["GET /v1/share-tokens", "GET /v1/share-tokens?cursor=c2"]);
    expect(r.ok && r.data.map((t) => t.id)).toEqual(["k1", "k2"]);
  });

  it("NEW-E-7 FE: a list that never ends is a degraded answer after a bound, not an endless loop", async () => {
    const { listShareTokens } = await import("@/lib/api/reports");
    fallback = page([{ id: "k" }], "again");
    const r = await listShareTokens();
    expect(r).toMatchObject({ ok: false, status: 503, error: { code: "degraded" } });
    expect(seen.length).toBeLessThanOrEqual(25);
  });

  it("NEW-E-7 FE: a failed later page is the error, never a silently shorter list", async () => {
    const { listSchedules } = await import("@/lib/api/reports");
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => (seen.push(req.url), seen.length === 1 ? new Response(JSON.stringify(page([{ id: "s1" }], "c2")), { status: 200 }) : new Response(JSON.stringify({ error: { code: "internal_error", message: "x", request_id: "r" } }), { status: 500 }))));
    const r = await listSchedules();
    expect(r.ok).toBe(false);
  });
});

describe("checkpoint-6 FE: share-link views are read one page at a time", () => {
  it("NEW-E-7 FE: getShareTokenViews(id, cursor) sends the cursor and returns the page's cursor, without reading further", async () => {
    const { getShareTokenViews } = await import("@/lib/api/reports");
    queue.push(page([{ at: "2026-10-01T00:00:00Z" }], "v2"));
    const first = await getShareTokenViews("k1");
    expect(seen).toEqual(["GET /v1/share-tokens/k1/views"]);
    expect(first.ok && first.pagination).toEqual({ cursor_next: "v2", has_more: true, limit: 1 });
    queue.push(page([{ at: "2026-09-01T00:00:00Z" }], null));
    await getShareTokenViews("k1", "v2");
    expect(seen).toEqual(["GET /v1/share-tokens/k1/views", "GET /v1/share-tokens/k1/views?cursor=v2"]);
  });
});
