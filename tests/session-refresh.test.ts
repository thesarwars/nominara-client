// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mergeCookieHeader, parseSetCookie, refreshSession, resetRefreshFlights } from "@/lib/session/refresh";

const ACCESS = "__Host-nominara-access=A2; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax";
const REFRESH = "__Host-nominara-refresh=R2; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax";

function fakeApi(delayMs = 20) {
  const send = vi.fn(async (_req: Request) => {
    await new Promise((r) => setTimeout(r, delayMs));
    const h = new Headers();
    h.append("set-cookie", ACCESS);
    h.append("set-cookie", REFRESH);
    return new Response(null, { status: 200, headers: h });
  });
  return send;
}

describe("NEW-A-6 session refresh", () => {
  beforeEach(resetRefreshFlights);

  it("20 concurrent requests at expiry trigger exactly one /auth/refresh", async () => {
    const send = fakeApi();
    const results = await Promise.all(Array.from({ length: 20 }, () => refreshSession("R1", send, "http://api/v1/auth/refresh")));
    expect(send).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.ok)).toBe(true);
    // a straggler after the winner settled still reuses the result rather than replaying R1
    await refreshSession("R1", send, "http://api/v1/auth/refresh");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends only the refresh cookie, to the refresh URL", async () => {
    const send = fakeApi(0);
    await refreshSession("R1", send, "http://api/v1/auth/refresh");
    const req = send.mock.calls[0]![0];
    expect(req.url).toBe("http://api/v1/auth/refresh");
    expect(req.method).toBe("POST");
    expect(req.headers.get("cookie")).toBe("__Host-nominara-refresh=R1");
  });

  it("a rejected refresh is reported, and an unreachable API is a 503, not a throw", async () => {
    const rejected = await refreshSession("X", async () => new Response(null, { status: 401 }), "http://api/r");
    expect(rejected).toEqual({ ok: false, status: 401 });
    const down = await refreshSession("Y", async () => Promise.reject(new Error("ECONNREFUSED")), "http://api/r");
    expect(down).toEqual({ ok: false, status: 503 });
  });

  it("parses Set-Cookie attributes and merges rotated cookies into the request header", () => {
    const c = parseSetCookie(ACCESS);
    expect(c).toMatchObject({ name: "__Host-nominara-access", value: "A2", maxAge: 900, httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    const merged = mergeCookieHeader("__Host-nominara-refresh=R1; theme=dark", [c, parseSetCookie(REFRESH)]);
    expect(merged).toBe("__Host-nominara-refresh=R2; theme=dark; __Host-nominara-access=A2");
  });
});
