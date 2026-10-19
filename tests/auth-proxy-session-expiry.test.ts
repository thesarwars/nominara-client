// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRefreshFlights } from "@/lib/session/refresh";

/**
 * STORY-125 review round 2: the auth proxy is public to proxy.ts (it never refreshes /api/auth/*), so a tab idle past the
 * 15-minute access cookie reaches /v1/auth/logout and /v1/workspaces/:id/switch with no access token. Both must recover:
 * refresh once, retry once, relay the rotated cookies. A session that is already gone is a signed-out user, not a failure.
 */
const jar = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar.cookies].map(([name, value]) => ({ name, value })),
    get: (n: string) => (jar.cookies.has(n) ? { value: jar.cookies.get(n) } : undefined),
  }),
  headers: async () => new Headers(),
}));

const NEW_ACCESS = "__Host-nominara-access=NEW; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax";
const NEW_REFRESH = "__Host-nominara-refresh=R2; Max-Age=1000; Path=/; HttpOnly; Secure; SameSite=Lax";
const NEW_CSRF = "__Host-nominara-csrf=CSRF-NEW; Max-Age=900; Path=/; Secure; SameSite=Lax";
const CLEARED = ["__Host-nominara-access=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax", "__Host-nominara-refresh=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax"];
const unauth = () => new Response(JSON.stringify({ error: { code: "unauthenticated" } }), { status: 401, headers: { "content-type": "application/json" } });
const lines = (...c: string[]) => {
  const h = new Headers({ "content-type": "application/json" });
  for (const x of c) h.append("set-cookie", x);
  return h;
};
const names = (res: Response) => res.headers.getSetCookie().map((c) => c.split("=")[0]);
const isExpiry = (c: string) => /Max-Age=0/.test(c);

let fetchMock: ReturnType<typeof vi.fn>;
let n = 0;
beforeEach(() => {
  resetRefreshFlights();
  jar.cookies = new Map([["__Host-nominara-refresh", `R1-${++n}`]]); // the access cookie has expired and is gone
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_DATA", "api");
  vi.stubEnv("NOMINARA_API_URL", "http://api.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const call = async (path: string[]) => {
  vi.resetModules();
  const { POST } = await import("@/app/api/auth/[...path]/route");
  return POST(new Request(`http://app.test/api/auth/${path.join("/")}`, { method: "POST" }), { params: Promise.resolve({ path }) });
};
const urls = () => fetchMock.mock.calls.map((c) => (c[0] as Request).url);

describe("STORY-125 #6: sign-out after the access cookie expired", () => {
  it("STORY-125 #6: expired access + valid refresh token: one refresh, one retry carrying the new access token, logout succeeds", async () => {
    fetchMock
      .mockResolvedValueOnce(unauth())
      .mockResolvedValueOnce(new Response("{}", { status: 200, headers: lines(NEW_ACCESS, NEW_REFRESH, NEW_CSRF) }))
      .mockResolvedValueOnce(new Response("", { status: 200, headers: lines(...CLEARED) }));
    const res = await call(["logout"]);
    expect(urls()).toEqual(["http://api.test/v1/auth/logout", "http://api.test/v1/auth/refresh", "http://api.test/v1/auth/logout"]);
    const retry = fetchMock.mock.calls[2]![0] as Request;
    expect(retry.headers.get("cookie")).toContain("__Host-nominara-access=NEW");
    expect(retry.headers.get("x-nominara-csrf-token")).toBe("CSRF-NEW");
    expect(res.status).toBe(200);
    // The logout's clearing lines come LAST, so the browser ends with no session rather than the rotated one.
    const set = res.headers.getSetCookie();
    expect(set.slice(-2)).toEqual(CLEARED);
  });
  it("STORY-125 #6: a revoked session (refresh rejected) is signed out: 200, access/refresh/csrf cookies expired", async () => {
    fetchMock.mockResolvedValueOnce(unauth()).mockResolvedValueOnce(new Response("{}", { status: 401 }));
    const res = await call(["logout"]);
    expect(urls()).toEqual(["http://api.test/v1/auth/logout", "http://api.test/v1/auth/refresh"]);
    expect(res.status).toBe(200);
    const set = res.headers.getSetCookie();
    expect(set.every(isExpiry)).toBe(true);
    expect(names(res).sort()).toEqual(["__Host-nominara-access", "__Host-nominara-csrf", "__Host-nominara-refresh"]);
  });
  it("STORY-125 #6: still 401 after a successful refresh: the session is gone, same outcome", async () => {
    fetchMock.mockResolvedValueOnce(unauth()).mockResolvedValueOnce(new Response("{}", { status: 200, headers: lines(NEW_ACCESS) })).mockResolvedValueOnce(unauth());
    const res = await call(["logout"]);
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toHaveLength(3);
    expect(res.headers.getSetCookie().every(isExpiry)).toBe(true); // the rotated cookies are not relayed for a session that is gone
  });
  it("STORY-125 #6: no refresh cookie at all and a 401: already signed out, 200 with cookies expired", async () => {
    jar.cookies.clear();
    fetchMock.mockResolvedValueOnce(unauth());
    const res = await call(["logout"]);
    expect(urls()).toEqual(["http://api.test/v1/auth/logout"]);
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toHaveLength(3);
    expect(res.headers.getSetCookie().every(isExpiry)).toBe(true);
  });
  it("STORY-125 #6: refresh unreachable (503) is NOT a sign-out: the failure is reported and no cookie is expired", async () => {
    fetchMock.mockResolvedValueOnce(unauth()).mockResolvedValueOnce(new Response("{}", { status: 503 }));
    const res = await call(["logout"]);
    expect(res.status).toBe(503);
    expect(res.headers.getSetCookie()).toEqual([]);
  });
  it("STORY-125 #6: a 5xx from logout itself never triggers a refresh", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    const res = await call(["logout"]);
    expect(res.status).toBe(500);
    expect(urls()).toHaveLength(1);
  });
});

describe("STORY-125 #3: workspace switch after the access cookie expired", () => {
  it("STORY-125 #3: refresh once, retry the switch, relay the refresh cookies first and the switch's cookies last", async () => {
    const SWITCHED = "__Host-nominara-access=SWITCHED; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax";
    fetchMock
      .mockResolvedValueOnce(unauth())
      .mockResolvedValueOnce(new Response("{}", { status: 200, headers: lines(NEW_ACCESS, NEW_REFRESH, NEW_CSRF) }))
      .mockResolvedValueOnce(new Response("{}", { status: 200, headers: lines(SWITCHED) }));
    const res = await call(["switch", "w2"]);
    expect(urls()).toEqual(["http://api.test/v1/workspaces/w2/switch", "http://api.test/v1/auth/refresh", "http://api.test/v1/workspaces/w2/switch"]);
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().at(-1)).toBe(SWITCHED);
    expect(res.headers.getSetCookie()).toContain(NEW_REFRESH);
  });
  it("STORY-125 #3: a revoked session on switch stays a 401 and expires the cookies, so the client can route to sign-in", async () => {
    fetchMock.mockResolvedValueOnce(unauth()).mockResolvedValueOnce(new Response("{}", { status: 401 }));
    const res = await call(["switch", "w2"]);
    expect(res.status).toBe(401);
    expect(res.headers.getSetCookie()).toHaveLength(3);
    expect(res.headers.getSetCookie().every(isExpiry)).toBe(true);
  });
  it("STORY-125 #4: a refused switch (403) never refreshes", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 403 }));
    const res = await call(["switch", "w2"]);
    expect(res.status).toBe(403);
    expect(urls()).toHaveLength(1);
  });
});
