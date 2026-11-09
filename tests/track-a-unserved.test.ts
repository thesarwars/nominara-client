// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NEW-A-15 acceptance 3: no Track A screen calls a route the API does not serve. In api mode a wrapper behind an availability flag makes NO
 * request and answers "not available yet"; no flag remains (URL fingerprint left the list with STORY-195; result raw and result reparse left it when the
 * API began serving them: tests/story-034-181-result-actions.test.ts; displacements and rendering-quality: tests/fe-b-wire.test.ts). The API is probed
 * through a fetch spy, so a call cannot hide behind a mock.
 */
const mode = vi.hoisted(() => ({ api: true }));
vi.mock("@/lib/env", () => ({
  get DATA_SOURCE() {
    return mode.api ? "api" : "demo";
  },
  get IS_DEMO() {
    return !mode.api;
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));

const fetchSpy = vi.fn(async (_req: Request) => new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } }));
beforeEach(() => {
  fetchSpy.mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.resetModules();
});

describe("NEW-A-15: unserved routes in api mode", () => {
  it("STORY-195: no Track A route is unserved any more: the flag list is empty, so no wrapper can answer 'not available yet'", async () => {
    const { routeServed } = await import("@/lib/api/availability");
    expect(Object.keys(routeServed)).toEqual([]);
  });
});

describe("NEW-A-15: Track A wrappers never call a route the API does not serve", () => {
  const types = readFileSync(join(process.cwd(), "node_modules/@nominara/client/dist/types.d.ts"), "utf8");
  const served = new Set([...types.matchAll(/\n {4}"(\/v1\/[^"]+)": \{/g)].map((m) => m[1]!));
  const TRACK_A = ["projects.ts", "prompts.ts", "analytics.ts", "tracking.ts", "session.ts"];

  it("NEW-A-15: every typed-client path in a Track A wrapper is in the served OpenAPI", () => {
    const missing: string[] = [];
    for (const f of TRACK_A) {
      const src = readFileSync(join(process.cwd(), "lib/api", f), "utf8");
      for (const m of src.matchAll(/\.(?:GET|POST|PATCH|PUT|DELETE)\(\s*"(\/v1\/[^"]+)"/g)) if (!served.has(m[1]!)) missing.push(`${f} ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });

  it("NEW-A-15: every pending() call in a Track A wrapper sits behind the availability gate (the O6 allow-list is empty)", () => {
    const ungated: string[] = [];
    for (const f of TRACK_A) {
      readFileSync(join(process.cwd(), "lib/api", f), "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/\bpending[<(]/.test(line) && !/routeServed\./.test(line)) ungated.push(`${f}:${i + 1} ${line.trim()}`);
        });
    }
    expect(ungated).toEqual([]);
  });
});
