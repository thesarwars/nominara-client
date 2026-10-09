// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// After a plan change the API bumps entitlement_version, so every live session is 401 with the closed-taxonomy
// code `unauthenticated` and details.reason `entitlement_stale` (not `token_expired`). The silent refresh must
// treat it like an expired token: refresh once, retry once.
const set = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [{ name: "__Host-nominara-refresh", value: "R1" }],
    get: (n: string) => (n === "__Host-nominara-refresh" ? { name: n, value: "R1" } : undefined),
    set,
  }),
}));

const ACCESS = "__Host-nominara-access=A2; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax";
const REFRESH = "__Host-nominara-refresh=R2; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax";

const problem = (code: string, details?: Record<string, unknown>) =>
  new Response(JSON.stringify({ error: { code, message: "x", details, request_id: "r" } }), { status: 401, headers: { "content-type": "application/problem+json" } });

async function load() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_DATA", "api");
  vi.stubEnv("NOMINARA_API_URL", "http://api.test");
  const refresh = await import("@/lib/session/refresh");
  refresh.resetRefreshFlights();
  return (await import("@/lib/api/transport")).upstreamWithRefresh;
}

describe("upstreamWithRefresh on an entitlement-stale 401", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    set.mockClear();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const refreshed = () => {
    const h = new Headers();
    h.append("set-cookie", ACCESS);
    h.append("set-cookie", REFRESH);
    return new Response(null, { status: 200, headers: h });
  };

  it("refreshes once and retries once, returning the retried 200", async () => {
    fetchMock
      .mockResolvedValueOnce(problem("unauthenticated", { reason: "entitlement_stale" }))
      .mockResolvedValueOnce(refreshed())
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const res = await (await load())(new Request("http://api.test/v1/billing/entitlements"));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(new URL((fetchMock.mock.calls[1]![0] as Request).url).pathname).toBe("/v1/auth/refresh");
    expect(set).toHaveBeenCalledWith("__Host-nominara-access", "A2", expect.anything());
  });

  it("a second stale 401 after the retry is returned as-is (no loop)", async () => {
    fetchMock
      .mockResolvedValueOnce(problem("unauthenticated", { reason: "entitlement_stale" }))
      .mockResolvedValueOnce(refreshed())
      .mockResolvedValueOnce(problem("unauthenticated", { reason: "entitlement_stale" }));
    const res = await (await load())(new Request("http://api.test/v1/billing/entitlements"));
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("any other unauthenticated 401 does NOT trigger a refresh", async () => {
    fetchMock.mockResolvedValueOnce(problem("unauthenticated", { reason: "something_else" }));
    const res = await (await load())(new Request("http://api.test/v1/billing/entitlements"));
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("token_expired still refreshes", async () => {
    fetchMock.mockResolvedValueOnce(problem("token_expired")).mockResolvedValueOnce(refreshed()).mockResolvedValueOnce(new Response("{}", { status: 200 }));
    expect((await (await load())(new Request("http://api.test/v1/x"))).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
