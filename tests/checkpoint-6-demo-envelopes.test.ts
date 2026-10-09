// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/**
 * The demo backend answers like the API: the list endpoints the client types as cursor envelopes
 * carry `pagination`. A bare-list demo reply would hide a screen that ignores the cursor.
 */
const BASE = "http://demo.nominara.internal";
type Env = { data: unknown[]; pagination?: { cursor_next: string | null; has_more: boolean; limit: number } };
async function call(path: string, cookie?: string, method = "GET", body?: unknown) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: (await res.json()) as Env };
}

async function session() {
  const { res } = await call("/v1/auth/otp/verify", undefined, "POST", { email: DEMO_EMAIL, code: "12345678" });
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const projects = (await call("/v1/projects", cookie)).json.data as { id: string }[];
  return { cookie, projects };
}

describe("checkpoint-6 FE: demo list replies are cursor envelopes", () => {
  const lists: [string, (p: string) => string][] = [
    ["NEW-E-7 brand themes: GET /v1/agency/theme", () => "/v1/agency/theme"],
    ["NEW-B goals: GET /v1/projects/{id}/goals", (p) => `/v1/projects/${p}/goals`],
    ["NEW-E-7 scheduled reports: GET /v1/scheduled-reports", () => "/v1/scheduled-reports"],
    ["NEW-E-7 share links: GET /v1/share-tokens", () => "/v1/share-tokens"],
    ["NEW-D-1 api keys: GET /v1/api-keys", () => "/v1/api-keys"],
    ["NEW-D-1 invoices: GET /v1/billing/invoices", () => "/v1/billing/invoices"],
  ];
  for (const [name, path] of lists) {
    it(`${name} carries pagination`, async () => {
      const { cookie, projects } = await session();
      const { json } = await call(path(projects[0]!.id), cookie);
      expect(Array.isArray(json.data)).toBe(true);
      expect(json.pagination).toEqual({ cursor_next: null, has_more: false, limit: expect.any(Number) });
    });
  }

  it("NEW-E-7 share-link views: GET /v1/share-tokens/{id}/views pages and honours the cursor", async () => {
    const { cookie, projects } = await session();
    const minted = await call("/v1/share-tokens", cookie, "POST", { label: "Paging", scope_project_ids: [projects[0]!.id], scope_tabs: ["overview"], acknowledge_no_password: true });
    const { token, secret } = minted.json.data as unknown as { token: { id: string }; secret: string };
    for (let i = 0; i < 3; i++) await call("/v1/portal/session", undefined, "POST", { secret });
    const first = await call(`/v1/share-tokens/${token.id}/views?limit=2`, cookie);
    expect(first.json.data).toHaveLength(2);
    expect(first.json.pagination).toMatchObject({ has_more: true, limit: 2 });
    const next = await call(`/v1/share-tokens/${token.id}/views?limit=2&cursor=${first.json.pagination!.cursor_next}`, cookie);
    expect(next.json.data).toHaveLength(1);
    expect(next.json.pagination).toMatchObject({ cursor_next: null, has_more: false });
  });
});
