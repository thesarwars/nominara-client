// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-125 scenarios 3 and 6: the auth proxy is what carries the rotated (switch) and the cleared
 * (logout) session cookies to the browser. A switch whose Set-Cookie lines are not relayed leaves the
 * caller pinned to the old workspace, indistinguishable from never having called the server.
 */
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [{ name: "__Host-nominara-access", value: "OLD" }], get: (n: string) => (n === "__Host-nominara-csrf" ? { value: "CSRF-OLD" } : undefined) }),
  headers: async () => new Headers(),
}));

const ACCESS = "__Host-nominara-access=NEW; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax";
const CSRF = "__Host-nominara-csrf=CSRF-NEW; Max-Age=900; Path=/; Secure; SameSite=Lax";

async function load() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_DATA", "api");
  vi.stubEnv("NOMINARA_API_URL", "http://api.test");
  return await import("@/app/api/auth/[...path]/route");
}
const lines = (...c: string[]) => {
  const h = new Headers({ "content-type": "application/json" });
  for (const x of c) h.append("set-cookie", x);
  return h;
};
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const call = async (method: "POST", path: string[], url: string) => {
  const { POST } = await load();
  const res = await POST(new Request(url, { method }), { params: Promise.resolve({ path }) });
  const sent = fetchMock.mock.calls[0]![0] as Request;
  return { res, sent };
};

describe("STORY-125 #3: a workspace switch relays the rotated cookies to the browser", () => {
  it("STORY-125 #3: POST /api/auth/switch/w2 calls the API's switch route with the caller's session, and relays BOTH rotated Set-Cookie lines", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200, headers: lines(ACCESS, CSRF) }));
    const { res, sent } = await call("POST", ["switch", "w2"], "http://app.test/api/auth/switch/w2");
    expect(sent.url).toBe("http://api.test/v1/workspaces/w2/switch");
    expect(sent.method).toBe("POST");
    expect(sent.headers.get("cookie")).toContain("__Host-nominara-access=OLD");
    expect(sent.headers.get("x-nominara-csrf-token")).toBe("CSRF-OLD");
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([ACCESS, CSRF]);
  });
  it("STORY-125 #4: a refused switch passes the refusal status through and relays no cookie", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 403, headers: lines() }));
    const { res } = await call("POST", ["switch", "w2"], "http://app.test/api/auth/switch/w2");
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});

describe("STORY-125 #6: sign-out ends the session server-side and clears the cookies", () => {
  it("STORY-125 #6: POST /api/auth/logout calls /v1/auth/logout and relays the clearing Set-Cookie lines", async () => {
    const cleared = ["__Host-nominara-access=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax", "__Host-nominara-refresh=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax"];
    fetchMock.mockResolvedValue(new Response("", { status: 200, headers: lines(...cleared) }));
    const { res, sent } = await call("POST", ["logout"], "http://app.test/api/auth/logout");
    expect(sent.url).toBe("http://api.test/v1/auth/logout");
    expect(sent.method).toBe("POST");
    expect(res.headers.getSetCookie()).toEqual(cleared);
  });
});
