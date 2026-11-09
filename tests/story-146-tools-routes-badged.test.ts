// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// STORY-146: nominara-api serves no /v1/tools/* route yet (STORY-078+). Every tools call the app makes must either hit
// a route the typed client serves, or be on the reviewed demo-served allow-list (lib/api/demo-served.ts) so it runs on
// demo data under a "Demo data" badge. Nothing may reach the API only to 404 with no badge.
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const norm = (p: string) => p.replace(/\$\{[^}]+\}/g, "{id}");

/** Every (method, /v1 path) of a /v1/tools/* call the app issues, read from the two places that issue them. */
function toolCalls(): { method: string; path: string }[] {
  const out: { method: string; path: string }[] = [];
  for (const m of read("lib/api/tools.ts").matchAll(/pending<[^>]*>\(\s*"(GET|POST|PATCH|PUT|DELETE)",\s*[`"](\/tools\/(?:[^`"?$]|\$\{id\})*)/g)) out.push({ method: m[1]!, path: norm(`/v1${m[2]}`) });
  // A route moved to the typed client (`.GET("/v1/tools/runs", …)`) is still a tools call the app issues: counting it keeps the scan whole.
  for (const m of read("lib/api/tools.ts").matchAll(/\.(GET|POST|PATCH|PUT|DELETE)\(\s*"(\/v1\/tools\/[^"]+)"/g)) out.push({ method: m[1]!, path: norm(m[2]!) });
  for (const m of read("app/api/stream/tools/[tool]/route.ts").matchAll(/"(\/v1\/tools\/[^"]+)"/g)) out.push({ method: "POST", path: m[1]! });
  return out;
}

function clientServed(): Set<string> {
  const types = read("node_modules/@nominara/client/dist/types.d.ts");
  const served = new Set<string>();
  const blocks = types.split(/\n {4}"(\/v1\/[^"]+)": \{\n/).slice(1);
  for (let i = 0; i < blocks.length; i += 2) for (const m of blocks[i + 1]!.split("\n    };")[0]!.matchAll(/^ {8}(get|put|post|delete|patch): operations\[/gm)) served.add(`${m[1]!.toUpperCase()} ${blocks[i]}`);
  return served;
}

describe("STORY-146: every /v1/tools/* call is served or badged demo", () => {
  it("STORY-146 AC1: the scan finds the tool calls (not vacuous), including both streamed ones", () => {
    const paths = toolCalls().map((c) => c.path);
    expect(paths.length).toBeGreaterThanOrEqual(10);
    expect(paths).toContain("/v1/tools/visibility-scan");
    expect(paths).toContain("/v1/tools/prompt-research/run");
  });

  it("STORY-146 AC1: each tools call hits a route the API serves or is on the demo-served allow-list", async () => {
    const { isDemoServed } = await import("@/lib/api/demo-served");
    const served = clientServed();
    const neither = toolCalls().filter((c) => !served.has(`${c.method} ${c.path}`) && !isDemoServed(c.method, c.path.replace(/\{id\}/g, "abc")));
    expect(neither).toEqual([]);
  });

  it("STORY-146 AC1: every tool page that runs on demo data carries the badge route (no `route: null` for an unserved tool)", async () => {
    const { isDemoListed } = await import("@/lib/api/demo-served");
    const page = read("app/(dashboard)/tools/[tool]/page.tsx");
    const routes = [...page.matchAll(/route: (null|\["(\w+)", "([^"]+)"\])/g)];
    expect(routes.length).toBe(6);
    // STORY-095: a tool may carry `route: null` only when the typed client serves its POST (the Visibility Scan, STORY-079).
    const served = clientServed();
    const slugs = [...page.matchAll(/"([a-z-]+)": \{ title: "[^"]+", C: \w+, route: (null|\[)/g)];
    expect(slugs.length).toBe(6);
    for (const [i, r] of routes.entries()) {
      // Prompt Research (STORY-080) is served as /prompt-research/discover|keep|run; every other served tool is one POST on its slug.
      if (r[1] === "null") expect(served.has(`POST /v1/tools/${slugs[i]![1]}`) || served.has(`POST /v1/tools/${slugs[i]![1]}/run`), `${slugs[i]![1]} claims the API serves it`).toBe(true);
      else expect(isDemoListed(r[2]!, r[3]!)).toBe(true);
    }
  });

  it("STORY-146 AC1: the Alignment open (STORY-192) now goes to the API, no longer to the demo backend; the scan (STORY-079) and Schema Builder Save (STORY-083) go to the API", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 404 }));
    vi.stubGlobal("fetch", fetchSpy);
    vi.resetModules();
    const { upstream } = await import("@/lib/api/transport");
    const { DEMO_SOURCE_HEADER } = await import("@/lib/api/demo-served");
    const run = await upstream(new Request("http://api.test/v1/geo/alignment", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }));
    expect(run.headers.get(DEMO_SOURCE_HEADER)).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockClear();
    const save = await upstream(new Request("http://api.test/v1/tools/schema-builder", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }));
    expect(save.headers.get(DEMO_SOURCE_HEADER)).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockClear();
    const scan = await upstream(new Request("http://api.test/v1/tools/visibility-scan", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }));
    expect(scan.headers.get(DEMO_SOURCE_HEADER)).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
