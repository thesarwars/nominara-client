// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Review fix (STORY-115): the OAuth browser-binding cookie GscController.start sets on its reply must reach the browser,
 * or GET /v1/integrations/gsc/oauth/callback is refused. The callback must also be reachable on the app origin and
 * must send the operator back to settings with an outcome, not show the API's JSON.
 */
const jar = vi.hoisted(() => ({ set: [] as { name: string; value: string; opts: Record<string, unknown> }[], cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (name: string, value: string, opts: Record<string, unknown>) => jar.set.push({ name, value, opts }),
    getAll: () => [...jar.cookies].map(([name, value]) => ({ name, value })),
    get: (n: string) => (jar.cookies.has(n) ? { value: jar.cookies.get(n) } : undefined),
  }),
  headers: async () => new Headers(),
}));
const BIND = "__Host-nominara-oauth-binding=abc123; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax";
const ok = (setCookie: string[]) => {
  const h = new Headers({ "content-type": "application/json" });
  for (const c of setCookie) h.append("set-cookie", c);
  return new Response(JSON.stringify({ data: { authorization_url: "https://accounts.google.com/x", state_expires_at: "z", property_type: "domain" } }), { status: 200, headers: h });
};
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  jar.set = [];
  jar.cookies = new Map([["__Host-nominara-access", "ACC"], ["__Host-nominara-oauth-binding", "abc123"]]);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_DATA", "api");
  vi.stubEnv("NOMINARA_API_URL", "http://api.test");
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("STORY-115 review fix: consent start and callback", () => {
  it("STORY-115 AC C1: starting consent relays the binding Set-Cookie to the browser, hardened as the API issued it", async () => {
    fetchMock.mockResolvedValueOnce(ok([BIND]));
    const { startGscOauth } = await import("@/lib/api/gsc");
    const r = await startGscOauth("p1", "sc-domain:acme.com");
    expect(r.ok).toBe(true);
    expect(jar.set).toEqual([{ name: "__Host-nominara-oauth-binding", value: "abc123", opts: expect.objectContaining({ httpOnly: true, secure: true, path: "/", sameSite: "lax", maxAge: 600 }) }]);
  });

  it("STORY-115 AC C1: no other cookie the API sets on that reply is written by this relay", async () => {
    fetchMock.mockResolvedValueOnce(ok([BIND, "other=1; Path=/"]));
    const { startGscOauth } = await import("@/lib/api/gsc");
    await startGscOauth("p1", "sc-domain:acme.com");
    expect(jar.set.map((c) => c.name)).toEqual(["__Host-nominara-oauth-binding"]);
  });

  it("STORY-115 AC C2: the callback on the app origin forwards the query and the binding cookie, then returns to settings as connected", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "c1" } }), { status: 200 }));
    const { GET } = await import("@/app/v1/integrations/gsc/oauth/callback/route");
    const res = await GET(new Request("http://app.test/v1/integrations/gsc/oauth/callback?code=g&state=s"));
    const sent = fetchMock.mock.calls[0]![0] as Request;
    expect(sent.url).toBe("http://api.test/v1/integrations/gsc/oauth/callback?code=g&state=s");
    expect(sent.headers.get("cookie")).toContain("__Host-nominara-oauth-binding=abc123");
    expect(sent.redirect).toBe("manual");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/settings/integrations?gsc=connected");
    expect(res.headers.getSetCookie().join(";")).toMatch(/__Host-nominara-oauth-binding=;.*Max-Age=0/);
  });

  it("STORY-115 AC C2: a refused callback returns to settings saying refused, and an unreachable API says unavailable", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: "validation_failed", message: "x" } }), { status: 422 }));
    const { GET } = await import("@/app/v1/integrations/gsc/oauth/callback/route");
    const a = await GET(new Request("http://app.test/v1/integrations/gsc/oauth/callback?error=access_denied&state=s"));
    expect(a.headers.get("location")).toBe("/settings/integrations?gsc=refused");
    fetchMock.mockRejectedValueOnce(new Error("down"));
    const b = await GET(new Request("http://app.test/v1/integrations/gsc/oauth/callback?code=g&state=s"));
    expect(b.headers.get("location")).toBe("/settings/integrations?gsc=unavailable");
  });
});
