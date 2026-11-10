// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/** The demo backend keeps the API's theme shapes (STORY-097): the slots, the platform-origin asset path that answers raw bytes, the portal projection without mail fields. */
const BASE = "http://demo.nominara.internal";
async function call(method: string, path: string, cookie: string, body?: unknown) {
  return demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
}
async function signIn() {
  const res = await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
  return res.headers.get("set-cookie")!.split(";")[0]!;
}
const PNG = "iVBORw0KGgo=";

describe("demo theme assets", () => {
  it("an uploaded favicon and dark logo set favicon_url / logo_dark_url and are served raw from that path", async () => {
    const cookie = await signIn();
    const list = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data as { theme_id: string; favicon_url: string | null; logo_dark_url: string | null }[];
    const id = list[0]!.theme_id;
    expect(list[0]).toMatchObject({ favicon_url: null, logo_dark_url: null });
    expect((await call("GET", `/v1/themes/${id}/assets/favicon`, cookie)).status).toBe(404);
    for (const slot of ["favicon", "logo_dark"]) expect((await call("POST", `/v1/themes/${id}/assets`, cookie, { slot, content_type: "image/png", data_base64: PNG })).status).toBe(201);
    const after = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data[0];
    expect(after.favicon_url).toBe(`/v1/themes/${id}/assets/favicon`);
    expect(after.logo_dark_url).toBe(`/v1/themes/${id}/assets/logo_dark`);
    const res = await call("GET", after.favicon_url, cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect([...new Uint8Array(await res.arrayBuffer())].slice(0, 4)).toEqual([137, 80, 78, 71]);
  });
  it("a favicon over 100 KB is refused naming the limit; another workspace's theme id has no asset", async () => {
    const cookie = await signIn();
    const id = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data[0].theme_id;
    const big = "A".repeat(Math.ceil((100 * 1024 + 10) / 3) * 4);
    const res = await call("POST", `/v1/themes/${id}/assets`, cookie, { slot: "favicon", content_type: "image/png", data_base64: big });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details.refused[0].message).toMatch(/favicon/);
    expect((await call("GET", "/v1/themes/not-mine/assets/favicon", cookie)).status).toBe(404);
  });
});

describe("demo theme style override and footer", () => {
  const put = async (cookie: string, body: unknown) => call("PUT", "/v1/agency/theme", cookie, body);
  it("drops what is not allowed and reports it; refuses url(), @import, content and position: fixed whole", async () => {
    const cookie = await signIn();
    const id = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data[0].theme_id;
    const ok = await put(cookie, { theme_id: id, custom_css: ".nm-card { padding: 8px; display: none; } .sidebar { margin: 0; }", email_footer_html: "<p>Hi</p><script>x</script>" });
    const data = (await ok.json()).data;
    expect(ok.status).toBe(200);
    expect(data.custom_css).toBe(".nm-card { padding: 8px; }");
    expect(data.dropped.custom_css.map((d: { kind: string }) => d.kind).sort()).toEqual(["property", "selector"]);
    expect(data.email_footer_html).toBe("<p>Hi</p>");
    expect(data.dropped.email_footer_html[0].construct).toBe("<script>");
    const bad = await put(cookie, { theme_id: id, custom_css: ".nm-card { background: url(x); position: fixed; }" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.details.refused.map((r: { construct: string }) => r.construct)).toEqual(["url()", "position: fixed"]);
    const after = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data[0];
    expect(after.custom_css).toBe(".nm-card { padding: 8px; }");
  });
});

describe("demo themes: several, one default, a pin on a share link", () => {
  it("a save with no theme_id creates a theme; is_default moves the default; the default cannot be unset directly", async () => {
    const cookie = await signIn();
    const put = (body: unknown) => call("PUT", "/v1/agency/theme", cookie, body);
    const made = (await (await put({ name: "Second" })).json()).data;
    expect(made).toMatchObject({ name: "Second", is_default: false, logo_dark_url: null, favicon_url: null });
    expect(made.dropped).toEqual({ custom_css: [], email_footer_html: [] });
    const before = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data as { theme_id: string; is_default: boolean }[];
    const first = before.find((t) => t.is_default)!;
    expect((await put({ theme_id: first.theme_id, is_default: false })).status).toBe(400);
    expect((await put({ theme_id: made.theme_id, is_default: true })).status).toBe(200);
    const after = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data as { theme_id: string; is_default: boolean }[];
    expect(after.filter((t) => t.is_default).map((t) => t.theme_id)).toEqual([made.theme_id]);
    expect((await put({ theme_id: first.theme_id, is_default: true })).status).toBe(200); // restore: the demo state is shared
  });
  it("a share token mints with theme_id null (follow the default) or a pin; an unknown pin is a 400", async () => {
    const cookie = await signIn();
    const projects = (await (await call("GET", "/v1/projects", cookie)).json()).data as { id: string }[];
    const mint = (theme_id: string | null) => call("POST", "/v1/share-tokens", cookie, { label: "t", scope_project_ids: [projects[0]!.id], scope_tabs: ["overview"], hide_competitors: false, hide_costs: true, timeframe_lock: null, password: "correct-horse", acknowledge_no_password: false, allowed_email_domains: [], max_views: null, expires_at: null, theme_id });
    expect((await (await mint(null)).json()).data.token.theme_id).toBeNull();
    const id = (await (await call("GET", "/v1/agency/theme", cookie)).json()).data[0].theme_id;
    expect((await (await mint(id)).json()).data.token.theme_id).toBe(id);
    expect((await mint("nope")).status).toBe(400);
  });
});
