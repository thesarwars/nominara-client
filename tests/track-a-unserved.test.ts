// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NEW-A-15 acceptance 3: no Track A screen calls a route the API does not serve. In api mode the
 * four unserved routes (rendering-quality, result raw, result reparse, URL fingerprint; displacements
 * left this list at checkpoint 3 when the API began serving them: tests/fe-b-wire.test.ts) make NO request and answer "not available yet"; in demo mode (which implements them)
 * they still work. The API is probed through a fetch spy, so a call cannot hide behind a mock.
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

const UNSERVED = [
  ["getRenderingAttributes", "@/lib/api/projects", ["p1"]],
  ["fingerprintUrl", "@/lib/api/projects", ["https://acme.test"]],
  ["getRawUrl", "@/lib/api/prompts", ["r1"]],
  ["reparseResult", "@/lib/api/prompts", ["r1"]],
] as const;

describe("NEW-A-15: unserved routes in api mode", () => {
  for (const [fn, mod, args] of UNSERVED) {
    it(`NEW-A-15: ${fn} issues no request and reports not-available-yet (api mode)`, async () => {
      mode.api = true;
      const m = (await import(/* @vite-ignore */ mod)) as Record<string, (...a: unknown[]) => Promise<{ ok: boolean; status: number; error: { details?: { reason?: string } } }>>;
      const r = await m[fn]!(...args);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(r.ok).toBe(false);
      expect(r.status).toBe(404);
      expect(r.error.details?.reason).toBe("not_available_yet");
    });
    it(`NEW-A-15: ${fn} still reaches the demo backend in demo mode`, async () => {
      mode.api = false;
      const m = (await import(/* @vite-ignore */ mod)) as Record<string, (...a: unknown[]) => Promise<{ error?: { details?: { reason?: string } } }>>;
      const r = await m[fn]!(...args);
      expect(r.error?.details?.reason).not.toBe("not_available_yet");
    });
  }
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
