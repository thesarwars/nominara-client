// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NEW-A-16: while DATA_SOURCE=api, a route on ONE reviewed allow-list is served by the demo backend
 * and its response is marked as demo data; every other route goes to the API, and nothing that the
 * API answers (5xx, 404, anything) is ever replaced by demo data.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));

const apiCalls: string[] = [];
let apiReply: { status: number; body: unknown } = { status: 200, body: { data: [] } };
const fetchSpy = vi.fn(async (req: Request) => {
  apiCalls.push(`${req.method} ${new URL(req.url).pathname}`);
  return new Response(JSON.stringify(apiReply.body), { status: apiReply.status, headers: { "content-type": "application/json" } });
});

beforeEach(() => {
  apiCalls.length = 0;
  apiReply = { status: 200, body: { data: [] } };
  fetchSpy.mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.resetModules();
});

const get = (path: string, method = "GET") => new Request(`http://api.test${path}`, { method });

describe("NEW-A-16: the allow-list is one reviewed constant", () => {
  it("NEW-A-16-1: isDemoServed matches method + path template; a path not on the list is never demo", async () => {
    const { DEMO_SERVED_ROUTES, isDemoServed } = await import("@/lib/api/demo-served");
    expect(DEMO_SERVED_ROUTES.length).toBeGreaterThan(0);
    for (const r of DEMO_SERVED_ROUTES) {
      expect(isDemoServed(r.method, r.path.replace(/\{[^}]+\}/g, "abc"))).toBe(true);
      expect(r.why.length).toBeGreaterThan(10);
    }
    expect(isDemoServed("GET", "/v1/projects/p1/scorecards")).toBe(false);
    expect(isDemoServed("GET", "/v1/projects/p1/aux-findings")).toBe(false);
    expect(isDemoServed("DELETE", "/v1/geo/alignment/x")).toBe(false); // method matters
    expect(isDemoServed("GET", "/v1/geo/alignment/x/../../me")).toBe(false);
  });

  it("NEW-A-16-2: no allow-listed route is served by the typed client (removing an entry is the only change when its endpoint lands)", async () => {
    const { DEMO_SERVED_ROUTES } = await import("@/lib/api/demo-served");
    const types = readFileSync(join(process.cwd(), "node_modules/@nominara/client/dist/types.d.ts"), "utf8");
    const blocks = types.split(/\n {4}"(\/v1\/[^"]+)": \{\n/).slice(1);
    const served = new Set<string>();
    for (let i = 0; i < blocks.length; i += 2) for (const m of blocks[i + 1]!.split("\n    };")[0]!.matchAll(/^ {8}(get|put|post|delete|patch): operations\[/gm)) served.add(`${m[1]!.toUpperCase()} ${blocks[i]}`);
    expect(DEMO_SERVED_ROUTES.filter((r) => served.has(`${r.method} ${r.path}`))).toEqual([]);
  });

  it("NEW-A-16-3: the routes the Track A screens treat as not-available (NEW-A-15) are not on the list", async () => {
    const { DEMO_SERVED_ROUTES } = await import("@/lib/api/demo-served");
    const paths = DEMO_SERVED_ROUTES.map((r) => r.path);
    for (const p of ["/v1/projects/{id}/rendering-quality", "/v1/results/{id}/raw", "/v1/results/{id}/reparse", "/v1/projects/fingerprint", "/v1/projects/{id}/displacements"]) expect(paths).not.toContain(p);
  });
});

describe("NEW-A-16: routing in api mode", () => {
  it("NEW-A-16-4: an allow-listed route is answered by the demo backend, makes no API request, and carries the demo-data header", async () => {
    const { upstream } = await import("@/lib/api/transport");
    const { DEMO_SERVED_ROUTES, DEMO_SOURCE_HEADER } = await import("@/lib/api/demo-served");
    const r = DEMO_SERVED_ROUTES.find((x) => x.method === "GET")!;
    const res = await upstream(get(r.path.replace(/\{[^}]+\}/g, "abc")));
    expect(apiCalls).toEqual([]);
    expect(res.headers.get(DEMO_SOURCE_HEADER)).toBe("demo");
  });

  it("NEW-A-16-5: a route that is not on the list goes to the API and its response is not marked demo", async () => {
    const { upstream } = await import("@/lib/api/transport");
    const { DEMO_SOURCE_HEADER } = await import("@/lib/api/demo-served");
    const res = await upstream(get("/v1/projects/p1/scorecards"));
    expect(apiCalls).toEqual(["GET /v1/projects/p1/scorecards"]);
    expect(res.headers.get(DEMO_SOURCE_HEADER)).toBeNull();
  });

  for (const status of [404, 500, 502, 503]) {
    it(`NEW-A-16-6: a ${status} from the API on a non-listed route is surfaced as an error, never replaced by demo data`, async () => {
      const { getLatestAudit } = await import("@/lib/api/aux");
      apiReply = { status, body: { type: "x", title: "t", status, detail: "d", error: { code: status === 404 ? "not_found" : "internal_error", message: "boom", request_id: "r" } } };
      const r = await getLatestAudit("p1");
      expect(apiCalls).toEqual(["GET /v1/projects/p1/aux-audits"]);
      expect(r).toMatchObject({ ok: false, status });
      expect((r as { demo?: boolean }).demo).toBeUndefined();
    });
  }

  it("NEW-A-16-7: a network failure is a 503 degraded error, never demo data", async () => {
    const { getLatestAudit } = await import("@/lib/api/aux");
    fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await getLatestAudit("p1")).toMatchObject({ ok: false, status: 503, error: { code: "degraded" } });
  });

  it("NEW-A-16-8: an allow-listed answer reaches the caller flagged demo; unwrap marks the data so the screen can badge it", async () => {
    const { settle, pending } = await import("@/lib/api/transport");
    const { DEMO_SERVED_ROUTES } = await import("@/lib/api/demo-served");
    const { unwrap, isDemoData } = await import("@/lib/api/errors");
    const r = DEMO_SERVED_ROUTES.find((x) => x.method === "GET" && !x.path.includes("{"));
    expect(r, "the list needs at least one parameterless GET so this can be exercised").toBeDefined();
    const res = await pending<unknown>("GET", r!.path.replace(/^\/v1/, ""));
    expect(res).toMatchObject({ demo: true });
    if (res.ok) expect(isDemoData(unwrap(res))).toBe(true);
    const live = await settle(Promise.resolve({ data: { data: { a: 1 } }, response: new Response("{}") }));
    expect((live as { demo?: boolean }).demo).toBeUndefined();
    expect(isDemoData(unwrap(live))).toBe(false);
  });

  it("NEW-A-16-9: demo responses never carry wallet headers, so a demo answer cannot move the real credit chip", async () => {
    const { upstream } = await import("@/lib/api/transport");
    const { DEMO_SERVED_ROUTES } = await import("@/lib/api/demo-served");
    const r = DEMO_SERVED_ROUTES.find((x) => x.method === "GET")!;
    const res = await upstream(get(r.path.replace(/\{[^}]+\}/g, "abc")));
    expect([...res.headers.keys()].filter((k) => k.startsWith("x-nominara-credits") || k === "x-nominara-plan")).toEqual([]);
  });
});

describe("NEW-A-16: every allow-listed screen shows the Demo badge", () => {
  it("NEW-A-16-10: each screen named on the list renders DemoDataBadge from the data it fetched", async () => {
    const { DEMO_SERVED_ROUTES } = await import("@/lib/api/demo-served");
    const screens = [...new Set(DEMO_SERVED_ROUTES.map((r) => r.screen))];
    expect(screens.length).toBeGreaterThan(0);
    const missing = screens.filter((file) => !/DemoDataBadge/.test(readFileSync(join(process.cwd(), file), "utf8")));
    expect(missing).toEqual([]);
  });
});
