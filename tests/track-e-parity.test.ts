// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/**
 * NEW-E-FE: the demo backend (what e2e and `pnpm dev` run against) must return exactly the keys the
 * generated client's types declare for the Track E routes. The key lists below are copied from
 * node_modules/@nominara/client/dist/types.d.ts (operations listShareTokens, mintShareToken,
 * listShareTokenViews, listAgencyThemes, mintPortalSession); a change in the contract fails here first.
 */
async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}
const keys = (o: object) => Object.keys(o).sort();

const TOKEN_KEYS = ["allowed_email_domains", "created_at", "expires_at", "hide_competitors", "hide_costs", "id", "label", "last_viewed_at", "max_views", "password_required", "revoked_at", "scope_project_ids", "scope_tabs", "theme_id", "timeframe_lock", "token_prefix", "view_count"];
const THEME_KEYS = ["color_accent", "color_bg", "color_fg", "color_primary", "custom_css", "email_footer_html", "email_from_name", "email_reply_to", "favicon_url", "font_family", "hide_nominara_brand", "is_default", "logo_dark_url", "logo_url", "name", "theme_id"];
const VIEW_KEYS = ["at", "authenticated", "duration_s", "geo", "ip", "pages", "user_agent"];

describe("NEW-E-FE: the demo's Track E routes carry exactly the contract's keys", () => {
  it("NEW-E-FE AC11: share tokens (list, mint, revoke), views, themes and the portal session", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");

    const themes = (await call("GET", "/v1/agency/theme", cookie)).json.data;
    expect(keys(themes[0])).toEqual(THEME_KEYS);

    const minted = (await call("POST", "/v1/share-tokens", cookie, { label: "Client", scope_project_ids: [hub.id], scope_tabs: ["overview", "tasks"], hide_competitors: true, hide_costs: true, timeframe_lock: null, password: "correct-horse", acknowledge_no_password: false, allowed_email_domains: [], max_views: null, expires_at: null, theme_id: null })).json.data;
    expect(keys(minted)).toEqual(["secret", "token", "url"]);
    expect(keys(minted.token)).toEqual(TOKEN_KEYS);
    const listed = (await call("GET", "/v1/share-tokens", cookie)).json.data;
    expect(keys(listed[0])).toEqual(TOKEN_KEYS);
    expect(JSON.stringify(listed)).not.toContain(minted.secret);

    const session = await call("POST", "/v1/portal/session", undefined, { secret: minted.secret, password: "correct-horse" });
    expect(session.res.status).toBe(200);
    expect(keys(session.json.data)).toEqual(["expires_at"]);

    const views = (await call("GET", `/v1/share-tokens/${minted.token.id}/views`, cookie)).json.data;
    if (views.length) expect(keys(views[0])).toEqual(VIEW_KEYS);

    const revoked = (await call("DELETE", `/v1/share-tokens/${minted.token.id}`, cookie)).json.data;
    expect(keys(revoked)).toEqual(TOKEN_KEYS);
    expect(revoked.revoked_at).not.toBeNull();
    // After revoke the API answers 401 token_revoked; an unknown link is 401 unauthenticated (portal-gate.test AC20 pins both codes).
    const after = await call("POST", "/v1/portal/session", undefined, { secret: minted.secret, password: "correct-horse" });
    const unknown = await call("POST", "/v1/portal/session", undefined, { secret: "x".repeat(43), password: "correct-horse" });
    expect(after.res.status).toBe(401);
    expect(unknown.res.status).toBe(401);
    expect(after.json.error.code).toBe("token_revoked");
  });
});
