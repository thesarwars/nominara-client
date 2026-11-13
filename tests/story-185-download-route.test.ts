// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRefreshFlights } from "@/lib/session/refresh";

/**
 * STORY-185 AC-download: the browser holds the app's session cookie, not the API's host. GET /api/retention-export/{id}/download is the
 * app-origin door: it calls GET /v1/billing/retention-export/{id}/download server-side with the user's auth and the arrived
 * X-Forwarded-For, does NOT follow the API's 302, and hands its Location (the presign) to the browser.
 */
const jar = vi.hoisted(() => ({ cookies: new Map<string, string>(), xff: "203.0.113.9" as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar.cookies].map(([name, value]) => ({ name, value })),
    get: (n: string) => (jar.cookies.has(n) ? { value: jar.cookies.get(n) } : undefined),
  }),
  headers: async () => new Headers(jar.xff ? { "x-forwarded-for": jar.xff } : {}),
}));

const PRESIGN = "https://objects.example/reports/abc?X-Amz-Signature=sig";
let fetchMock: ReturnType<typeof vi.fn>;
let n = 0;
beforeEach(() => {
  resetRefreshFlights();
  jar.cookies = new Map([["__Host-nominara-access", "ACC"], ["__Host-nominara-refresh", `R-${++n}`]]);
  jar.xff = "203.0.113.9";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_DATA", "api");
  vi.stubEnv("NOMINARA_API_URL", "http://api.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const problem = (status: number, code: string) => new Response(JSON.stringify({ error: { code, message: "x" } }), { status, headers: { "content-type": "application/problem+json" } });
const call = async (id = "e1") => {
  vi.resetModules();
  const { GET } = await import("@/app/api/retention-export/[id]/download/route");
  return GET(new Request(`http://app.test/api/retention-export/${id}/download`), { params: Promise.resolve({ id }) });
};

describe("STORY-185 AC-download: /api/retention-export/{id}/download", () => {
  it("STORY-185 AC-download: forwards the user's cookie and the arrived X-Forwarded-For, and answers 302 to the presign without following it", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: PRESIGN } }));
    const res = await call();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = fetchMock.mock.calls[0]![0] as Request;
    expect(sent.url).toBe("http://api.test/v1/billing/retention-export/e1/download");
    expect(sent.redirect).toBe("manual");
    expect(sent.headers.get("cookie")).toContain("__Host-nominara-access=ACC");
    expect(sent.headers.get("x-forwarded-for")).toBe("203.0.113.9");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(PRESIGN);
  });

  it("STORY-185 AC-download: 503 degraded (the file is missing) is an error the UI can show, not a redirect", async () => {
    fetchMock.mockResolvedValueOnce(problem(503, "degraded"));
    const res = await call();
    expect(res.status).toBe(503);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toContain("The export isn’t available to download.");
  });

  it("STORY-185 AC-download: 404 stays 404", async () => {
    fetchMock.mockResolvedValueOnce(problem(404, "not_found"));
    expect((await call()).status).toBe(404);
  });

  it("STORY-185 AC-download: a 302 with no Location is a degraded answer, never a redirect to nowhere", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302 }));
    const res = await call();
    expect(res.status).toBe(503);
    expect(res.headers.get("location")).toBeNull();
  });

  it("STORY-185 AC-download: an expired access token refreshes once and retries once, relaying the rotated cookies", async () => {
    const h = new Headers();
    h.append("set-cookie", "__Host-nominara-access=NEW; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax");
    fetchMock
      .mockResolvedValueOnce(problem(401, "unauthenticated"))
      .mockResolvedValueOnce(new Response("{}", { status: 200, headers: h }))
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: PRESIGN } }));
    const res = await call();
    expect(fetchMock.mock.calls.map((c) => (c[0] as Request).url)).toEqual(["http://api.test/v1/billing/retention-export/e1/download", "http://api.test/v1/auth/refresh", "http://api.test/v1/billing/retention-export/e1/download"]);
    expect((fetchMock.mock.calls[2]![0] as Request).headers.get("cookie")).toContain("__Host-nominara-access=NEW");
    expect((fetchMock.mock.calls[1]![0] as Request).headers.get("x-forwarded-for")).toBe("203.0.113.9");
    expect(res.status).toBe(302);
    expect(res.headers.getSetCookie().join(";")).toContain("__Host-nominara-access=NEW");
  });

  it("STORY-185 AC-download: a session that is gone stays 401", async () => {
    fetchMock.mockResolvedValueOnce(problem(401, "unauthenticated")).mockResolvedValueOnce(new Response("{}", { status: 401 }));
    expect((await call()).status).toBe(401);
  });

  it("STORY-185 AC-download: the id is one path segment: a crafted id cannot reach another API route", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: PRESIGN } }));
    await call("../billing");
    expect((fetchMock.mock.calls[0]![0] as Request).url).toBe("http://api.test/v1/billing/retention-export/..%2Fbilling/download");
  });
});
