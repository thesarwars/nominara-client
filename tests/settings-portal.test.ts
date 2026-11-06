// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  return demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
}
const data = async (r: Response) => (await r.json()).data;

async function login() {
  const r = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
  return r.headers.get("set-cookie")!.split(";")[0]!;
}

describe("Settings (page-inventory §15)", () => {
  it("keeps region fixed, explains every debit, shows API key secrets once and resolves add-ons into entitlements", async () => {
    const cookie = await login();
    expect((await call("PATCH", `/v1/workspaces/${DEMO_WORKSPACE_ID}`, cookie, { region: "eu-central-1" })).status).toBe(400);
    expect((await call("DELETE", `/v1/workspaces/${DEMO_WORKSPACE_ID}`, cookie, { confirm_slug: "nope" })).status).toBe(400);

    const ledger = await data(await call("GET", "/v1/billing/wallet/ledger", cookie));
    expect(ledger.every((e: { entry_type: string; action_code: string | null }) => e.entry_type !== "commit" || e.action_code)).toBe(true);

    const k = await data(await call("POST", "/v1/api-keys", cookie, { name: "CI", permissions: ["workspace:read"] }));
    expect(k.secret.startsWith(k.key.key_prefix)).toBe(true);
    const listed = await data(await call("GET", "/v1/api-keys", cookie));
    expect(JSON.stringify(listed)).not.toContain(k.secret);

    const before = (await data(await call("GET", "/v1/billing/entitlements", cookie))).entitlements["projects.max"].value;
    const change = await call("POST", "/v1/billing/addons", cookie, { kind: "extra_project", quantity: 1 });
    expect(change.status).toBe(202);
    expect((await change.json()).data).toMatchObject({ kind: "extra_project", status: "pending", quantity_requested: 1 });
    const after = (await data(await call("GET", "/v1/billing/entitlements", cookie))).entitlements;
    expect(after["projects.max"].value).toBe(before + 1);
    expect(after["projects.max"].source).toBe("addon");

    expect((await call("PUT", "/v1/agency/theme", cookie, { color_fg: "#eeeeee", color_bg: "#ffffff" })).status).toBe(400); // the API answers 400 validation_failed (STORY-097), not 422
  });
});

describe("Client portal (page-inventory §16)", () => {
  it("gates on the password, locks after 5 failures, scopes reads to the token and dies on revoke", async () => {
    const cookie = await login();
    const hub = (await data(await call("GET", "/v1/projects", cookie))).find((p: { slug: string }) => p.slug === "hubspot-crm");
    const minted = await data(await call("POST", "/v1/share-tokens", cookie, { label: "Client", scope_project_ids: [hub.id], scope_tabs: ["overview", "growth_map"], password: "correct-horse", hide_competitors: true }));

    expect((await call("GET", "/v1/portal/overview")).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await call("POST", "/v1/portal/session", undefined, { secret: minted.secret, password: "wrong" })).status).toBe(401);
    expect((await call("POST", "/v1/portal/session", undefined, { secret: minted.secret, password: "correct-horse" })).status).toBe(429);

    const m2 = await data(await call("POST", "/v1/share-tokens", cookie, { label: "Client 2", scope_project_ids: [hub.id], scope_tabs: ["overview", "growth_map"], password: "correct-horse", hide_competitors: true }));
    const s = await call("POST", "/v1/portal/session", undefined, { secret: m2.secret, password: "correct-horse" });
    const pc = s.headers.get("set-cookie")!.split(";")[0]!;
    const ov = await data(await call("GET", "/v1/portal/overview", pc));
    expect(ov.projects.map((p: { id: string }) => p.id)).toEqual([hub.id]);
    const gm = await data(await call("GET", `/v1/portal/growth-map?project=${hub.id}`, pc));
    expect(gm.series.filter((x: { entity_type: string }) => x.entity_type === "competitor").every((x: { label: string }) => x.label.startsWith("Competitor "))).toBe(true);
    expect(gm.milestones.every((x: { visible_in_portal: boolean }) => x.visible_in_portal)).toBe(true);
    expect((await call("GET", `/v1/portal/tasks?project=${hub.id}`, pc)).status).toBe(403);

    await call("DELETE", `/v1/share-tokens/${m2.token.id}`, cookie);
    expect((await call("GET", "/v1/portal/overview", pc)).status).toBe(401); // 401 token_revoked, as the API answers
  });
});
