// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-181 hazard: the raw route's Location is third-party-controllable text that the drawer opens in a
 * tab. Only https (and http to localhost outside production) is opened; data: only in the demo backend.
 */
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));
afterEach(() => vi.unstubAllEnvs());
beforeEach(() => vi.resetModules());

const redirect = (location: string) => Promise.resolve({ response: new Response(JSON.stringify({ data: null }), { status: 302, headers: { location } }) });

async function settleIn(mode: "api" | "demo", location: string) {
  vi.resetModules();
  vi.doMock("@/lib/env", () => ({ DATA_SOURCE: mode, IS_DEMO: mode === "demo" }));
  const { settleRedirect } = await import("@/lib/api/transport");
  return settleRedirect(redirect(location));
}

describe("STORY-181: settleRedirect accepts only a safe Location", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "/relative/path", "//evil.test/x", "ftp://store.test/x", "not a url", "file:///etc/passwd"]) {
    it(`STORY-181-SAFE: api mode refuses ${bad}`, async () => {
      const r = await settleIn("api", bad);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.status).toBe(502);
      expect(!r.ok && r.error.code).toBe("internal_error");
      expect(!r.ok && r.error.message).toBe("The redirect pointed somewhere unsafe.");
    });
  }

  it("STORY-181-SAFE: api mode accepts an https URL", async () => {
    const r = await settleIn("api", "https://store.test/raw/r1?sig=abc");
    expect(r.ok && r.data.url).toBe("https://store.test/raw/r1?sig=abc");
  });

  it("STORY-181-SAFE: http is accepted for localhost outside production, refused for any other host and in production", async () => {
    expect((await settleIn("api", "http://localhost:9000/raw")).ok).toBe(true);
    expect((await settleIn("api", "http://store.test/raw")).ok).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    expect((await settleIn("api", "http://localhost:9000/raw")).ok).toBe(false);
  });

  it("STORY-181-SAFE: demo mode accepts the demo backend's data: URL; api mode does not", async () => {
    expect((await settleIn("demo", "data:application/json;charset=utf-8,%7B%7D")).ok).toBe(true);
    expect((await settleIn("api", "data:application/json;charset=utf-8,%7B%7D")).ok).toBe(false);
  });

  it("STORY-181-SAFE: demo mode still refuses javascript:", async () => {
    expect((await settleIn("demo", "javascript:alert(1)")).ok).toBe(false);
  });
});
