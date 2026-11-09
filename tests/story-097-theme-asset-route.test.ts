// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-097 AC "Assets are served from the platform's own origin": the app-origin door to GET /v1/themes/{id}/assets/{slot} (an <img> carries the session cookie). */
const { upstreamWithRefresh } = vi.hoisted(() => ({ upstreamWithRefresh: vi.fn() }));
vi.mock("@/lib/api/transport", () => ({ forwardedHeaders: async () => ({ cookie: "__Host-nominara-access=a" }), upstreamUrl: (p: string) => `http://api.test${p}`, upstreamWithRefresh }));
import { GET } from "@/app/v1/themes/[id]/assets/[slot]/route";

const ID = "0a1b2c3d-0000-4000-8000-000000000001";
const call = (id: string, slot: string) => GET(new Request(`http://app.test/v1/themes/${id}/assets/${slot}`), { params: Promise.resolve({ id, slot }) });
const png = () => new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "content-type": "image/png" } });
beforeEach(() => vi.resetAllMocks());

describe("GET /v1/themes/{id}/assets/{slot} on the app origin", () => {
  it("relays the image bytes with the session cookie, marks them non-sniffable and private", async () => {
    upstreamWithRefresh.mockResolvedValue(png());
    const res = await call(ID, "favicon");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toMatch(/private/);
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([137, 80, 78, 71]);
    const sent = upstreamWithRefresh.mock.calls[0]![0] as Request;
    expect(sent.url).toBe(`http://api.test/v1/themes/${ID}/assets/favicon`);
    expect(sent.method).toBe("GET");
    expect(sent.headers.get("cookie")).toContain("__Host-nominara-access");
  });
  it("keeps the API's Content-Security-Policy and no-store on the relayed image", async () => {
    upstreamWithRefresh.mockResolvedValue(new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "image/png", "content-security-policy": "default-src 'none'; sandbox", "cache-control": "private, no-store" } }));
    const res = await call(ID, "logo_light");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
  it("asks nothing of the API for an id or slot that is not one", async () => {
    for (const [id, slot] of [["..", "favicon"], ["a%2Fb", "favicon"], ["x y", "favicon"], [ID, "logo_evil"], [ID, "../x"]] as const) expect((await call(id, slot)).status).toBe(404);
    expect(upstreamWithRefresh).not.toHaveBeenCalled();
  });
  it("never relays a content type other than the three images, whatever the upstream says", async () => {
    upstreamWithRefresh.mockResolvedValue(new Response("<svg onload=alert(1)>", { status: 200, headers: { "content-type": "image/svg+xml" } }));
    expect((await call(ID, "logo_light")).status).toBe(502);
    upstreamWithRefresh.mockResolvedValue(new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
    expect((await call(ID, "logo_light")).status).toBe(502);
  });
  it("maps the API's refusals to a short plain answer", async () => {
    for (const [from, to] of [[404, 404], [401, 401], [403, 403], [500, 503]] as const) {
      upstreamWithRefresh.mockResolvedValue(new Response("{}", { status: from, headers: { "content-type": "application/problem+json" } }));
      const res = await call(ID, "logo_dark");
      expect(res.status).toBe(to);
      expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    }
  });
});
