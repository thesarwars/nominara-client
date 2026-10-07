// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRefreshFlights } from "@/lib/session/refresh";

const ACCESS = "__Host-nominara-access=A2; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax";
const REFRESH = "__Host-nominara-refresh=R2; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax";

async function loadProxy() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_DATA", "api");
  vi.stubEnv("NOMINARA_API_URL", "http://api.test");
  return (await import("@/proxy")).proxy;
}

const request = (path: string, cookie = "__Host-nominara-refresh=R1") => new NextRequest(`http://app.test${path}`, { headers: { cookie } });

describe("NEW-A-6 proxy.ts withFreshSession", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetRefreshFlights();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("a rejected refresh clears the __Host- refresh cookie WITH Secure and Path=/ (a cookie without Secure is ignored by the browser)", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    const res = await (await loadProxy())(request("/p/hubspot/overview"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/onboarding/auth");
    const cleared = res.headers.getSetCookie().find((c) => c.startsWith("__Host-nominara-refresh="));
    expect(cleared).toBeDefined();
    expect(cleared).toMatch(/Secure/i);
    expect(cleared).toMatch(/Path=\//i);
    expect(cleared).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  });

  it("a public path never triggers a refresh, so the redirect target cannot redirect again", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    const res = await (await loadProxy())(request("/onboarding/auth?next=%2Fp%2Fhubspot"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it("a successful refresh relays the rotated cookies to the browser and to the page being rendered", async () => {
    const h = new Headers();
    h.append("set-cookie", ACCESS);
    h.append("set-cookie", REFRESH);
    fetchMock.mockResolvedValue(new Response(null, { status: 200, headers: h }));
    const res = await (await loadProxy())(request("/p/hubspot/overview"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.headers.getSetCookie().join("\n")).toContain("__Host-nominara-access=A2");
    expect(res.headers.get("x-middleware-override-headers")).toContain("cookie");
  });

  it("proxy, route handlers and server actions share one flight even when the module is loaded twice", async () => {
    const h = new Headers();
    h.append("set-cookie", ACCESS);
    const send = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(null, { status: 200, headers: h });
    });
    vi.resetModules();
    const a = await import("@/lib/session/refresh");
    a.resetRefreshFlights();
    vi.resetModules();
    const b = await import("@/lib/session/refresh");
    expect(a).not.toBe(b);
    await Promise.all([a.refreshSession("R9", send, "http://api.test/v1/auth/refresh"), b.refreshSession("R9", send, "http://api.test/v1/auth/refresh")]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
