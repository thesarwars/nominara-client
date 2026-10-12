// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// STORY-148 (client half, carried into app-fnt-dev-main). The browser never reaches nominara-api; every call is a
// server-to-server hop from this app, so without a relayed X-Forwarded-For the API sees ONE address for every caller
// (rate-limit buckets, audit actorIp). The chain is RELAYED verbatim: nothing is invented when nothing arrived, and
// this app adds no entry (the API's TRUST_PROXY_HOPS counts only hops that append; this one relays).
let chain: string | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [{ name: "__Host-nominara-refresh", value: "R1" }],
    get: (n: string) => (n === "__Host-nominara-refresh" ? { name: n, value: "R1" } : undefined),
    set: () => undefined,
  }),
  headers: async () => new Headers(chain === null ? {} : { "x-forwarded-for": chain }),
}));

const ACCESS = "__Host-nominara-access=A2; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax";
const REFRESH = "__Host-nominara-refresh=R2; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax";
const CHAIN = "203.0.113.9, 10.0.0.2";

// Snapshot the header AT CALL TIME: a live reference would pass a relay moved below the fetch.
type Seen = { url: string; xff: string | null };
let seen: Seen[];
const fetchMock = vi.fn(async (req: Request) => {
  seen.push({ url: req.url, xff: req.headers.get("x-forwarded-for") });
  const path = new URL(req.url).pathname;
  if (path === "/v1/auth/refresh") {
    const h = new Headers();
    h.append("set-cookie", ACCESS);
    h.append("set-cookie", REFRESH);
    return new Response("{}", { status: 200, headers: h });
  }
  return new Response(JSON.stringify({ data: [], meta: {} }), { status: 200, headers: { "content-type": "application/json" } });
});

async function load<T>(mod: string): Promise<T> {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_DATA", "api");
  vi.stubEnv("NOMINARA_API_URL", "http://api.test");
  (await import("@/lib/session/refresh")).resetRefreshFlights();
  return (await import(/* @vite-ignore */ mod)) as T;
}

beforeEach(() => {
  seen = [];
  chain = CHAIN;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.doUnmock("@/lib/api/demo-served");
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("STORY-148 forwarded-for relay", () => {
  it("STORY-148 AC1: forwardedHeaders relays the arriving chain verbatim", async () => {
    const { forwardedHeaders } = await load<typeof import("@/lib/api/transport")>("@/lib/api/transport");
    expect((await forwardedHeaders())["x-forwarded-for"]).toBe(CHAIN);
  });

  it("STORY-148 AC3: nothing arrived, nothing is sent (never invented)", async () => {
    chain = null;
    const { forwardedHeaders } = await load<typeof import("@/lib/api/transport")>("@/lib/api/transport");
    expect(Object.keys(await forwardedHeaders())).not.toContain("x-forwarded-for");
  });

  it("STORY-148 AC3: a blank chain is treated as nothing", async () => {
    chain = "   ";
    const { forwardedHeaders } = await load<typeof import("@/lib/api/transport")>("@/lib/api/transport");
    expect(Object.keys(await forwardedHeaders())).not.toContain("x-forwarded-for");
  });

  it("STORY-148 AC2: the typed client carries the chain on the wire", async () => {
    const { client, params } = await load<typeof import("@/lib/api/transport")>("@/lib/api/transport");
    await (await client()).GET("/v1/projects", params({}));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.xff).toBe(CHAIN);
  });

  it("STORY-148 AC2: pending() calls carry the chain on the wire", async () => {
    const { pending } = await load<typeof import("@/lib/api/transport")>("@/lib/api/transport");
    await pending("GET", "/anything");
    expect(seen[0]!.xff).toBe(CHAIN);
  });

  it("STORY-148 AC2: the silent refresh inside upstreamWithRefresh carries the chain", async () => {
    fetchMock.mockImplementationOnce(async (req: Request) => {
      seen.push({ url: req.url, xff: req.headers.get("x-forwarded-for") });
      return new Response(JSON.stringify({ error: { code: "token_expired", message: "x", request_id: "r" } }), { status: 401 });
    });
    const { upstreamWithRefresh } = await load<typeof import("@/lib/api/transport")>("@/lib/api/transport");
    await upstreamWithRefresh(new Request("http://api.test/v1/projects", { headers: { "x-forwarded-for": CHAIN } }));
    const refresh = seen.find((s) => new URL(s.url).pathname === "/v1/auth/refresh");
    expect(refresh?.xff).toBe(CHAIN);
  });

  it("STORY-148 AC1: the /api/auth proxy relays the chain (the global ip bucket)", async () => {
    const { POST } = await load<typeof import("@/app/api/auth/[...path]/route")>("@/app/api/auth/[...path]/route");
    await POST(new Request("http://app.test/api/auth/otp/request", { method: "POST", body: "{}" }), { params: Promise.resolve({ path: ["otp", "request"] }) });
    expect(seen[0]!.xff).toBe(CHAIN);
  });

  it("STORY-148 AC1: the /api/auth proxy's refresh branch relays the chain", async () => {
    const { POST } = await load<typeof import("@/app/api/auth/[...path]/route")>("@/app/api/auth/[...path]/route");
    await POST(new Request("http://app.test/api/auth/refresh", { method: "POST" }), { params: Promise.resolve({ path: ["refresh"] }) });
    expect(seen.find((s) => new URL(s.url).pathname === "/v1/auth/refresh")?.xff).toBe(CHAIN);
  });

  it("STORY-148 AC2: the tool SSE relay relays the chain", async () => {
    // Today both streamed tools are demo-served and never reach the API (STORY-146); relay as if the API serves them.
    vi.doMock("@/lib/api/demo-served", async (orig) => ({ ...(await orig<object>()), isDemoServed: () => false }));
    const { POST } = await load<typeof import("@/app/api/stream/tools/[tool]/route")>("@/app/api/stream/tools/[tool]/route");
    await POST(new Request("http://app.test/api/stream/tools/visibility-scan", { method: "POST", body: "{}" }), { params: Promise.resolve({ tool: "visibility-scan" }) });
    expect(seen[0]!.xff).toBe(CHAIN);
  });

  it("STORY-148 AC2: proxy.ts's silent refresh relays the chain it received (read from the request)", async () => {
    chain = null; // proxy.ts has the NextRequest; it must not depend on headers()
    const { proxy } = await load<typeof import("@/proxy")>("@/proxy");
    await proxy(new NextRequest("http://app.test/p/x/overview", { headers: { cookie: "__Host-nominara-refresh=R1", "x-forwarded-for": CHAIN } }));
    expect(seen[0]!.xff).toBe(CHAIN);
  });

  it("STORY-148 AC3: proxy.ts sends nothing when nothing arrived", async () => {
    const { proxy } = await load<typeof import("@/proxy")>("@/proxy");
    await proxy(new NextRequest("http://app.test/p/x/overview", { headers: { cookie: "__Host-nominara-refresh=R1" } }));
    expect(seen[0]!.xff).toBeNull();
  });
});
