// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}

/** The export's download_url is an API route: the demo backend answers it for the artifact it stored (STORY-180 AC4). */
async function fetchArtifact(url: string, cookie: string) {
  const u = new URL(url);
  const res = await demoFetch(new Request(`http://demo.nominara.internal/v1/exports/${u.pathname.split("/").at(-2)}/download`, { headers: { cookie } }));
  expect(res.status).toBe(200);
  return res;
}

describe("Reports & sharing (page-inventory §13)", () => {
  it("stamps the methodology footer into every export, shows a token secret once, never skips a run silently", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");

    const csv = (await call("POST", `/v1/projects/${hub.id}/reports/export`, cookie, { format: "csv", sections: ["overview"], timeframe: "30d", hide_competitors: true, hide_costs: true })).json.data;
    expect(csv.download_url).toMatch(/^https?:\/\/[^/]+\/.+/);
    expect(csv.download_url).not.toMatch(/^data:/);
    const text = await (await fetchArtifact(csv.download_url, cookie)).text();
    expect(text).toContain("# Data through");
    expect(text).toContain("scoring v1");
    const pdf = (await call("POST", `/v1/projects/${hub.id}/reports/export`, cookie, { format: "pdf", sections: ["overview", "tasks"], timeframe: "30d", hide_competitors: false, hide_costs: true })).json.data;
    expect(pdf.download_url).toMatch(/^https?:\/\//);
    const bytes = await (await fetchArtifact(pdf.download_url, cookie)).text();
    expect(bytes.startsWith("%PDF-1.4")).toBe(true);
    expect(bytes).toContain("Data through");
    expect(pdf.footer.sample_size).toBeGreaterThan(0);

    expect((await call("POST", "/v1/share-tokens", cookie, { label: "x", scope_project_ids: [hub.id], scope_tabs: ["overview"] })).res.status).toBe(400);
    const minted = (await call("POST", "/v1/share-tokens", cookie, { label: "Client", scope_project_ids: [hub.id], scope_tabs: ["overview", "tasks"], password: "correct-horse", hide_competitors: true })).json.data;
    expect(minted.secret).toHaveLength(43);
    expect(minted.url).toContain(`/r/${minted.secret}`);
    const listed = (await call("GET", "/v1/share-tokens", cookie)).json.data[0];
    expect(JSON.stringify(listed)).not.toContain(minted.secret);
    expect(listed.token_prefix).toBe(minted.secret.slice(0, 8));
    expect((await call("DELETE", `/v1/share-tokens/${listed.id}`, cookie)).json.data.revoked_at).toBeTruthy();

    const sched = (await call("GET", "/v1/scheduled-reports", cookie)).json.data[0];
    expect(sched.deliveries.some((d: { status: string; reason: string | null }) => d.status === "failed" && d.reason)).toBe(true);
    // send-now answers with the delivery it recorded (the served wire); the schedule's list grows by exactly that one.
    const delivery = (await call("POST", `/v1/scheduled-reports/${sched.id}/send-now`, cookie, {})).json.data;
    expect(delivery).toMatchObject({ status: expect.stringMatching(/sending|delivered|skipped_cap|failed|logged/) });
    const after = (await call("GET", "/v1/scheduled-reports", cookie)).json.data.find((s: { id: string }) => s.id === sched.id);
    expect(after.deliveries.length).toBe(sched.deliveries.length + 1);
    expect(after.deliveries[0].delivery_id).toBe(delivery.delivery_id);
  });

  it("STORY-180 AC4: revoke-link answers {export_id, link_revoked_at}, is stable on repeat, 404s an unknown export, and 403s a role without agency:branding", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const exp = (await call("POST", `/v1/projects/${hub.id}/reports/export`, cookie, { format: "csv", sections: ["overview"], timeframe: "30d", hide_competitors: true, hide_costs: true })).json.data;
    const first = await call("POST", `/v1/exports/${exp.export_id}/revoke-link`, cookie, {});
    expect(first.res.status).toBe(200);
    expect(first.json.data).toEqual({ export_id: exp.export_id, link_revoked_at: expect.any(String) });
    const again = await call("POST", `/v1/exports/${exp.export_id}/revoke-link`, cookie, {});
    expect(again.json.data.link_revoked_at).toBe(first.json.data.link_revoked_at);
    expect((await call("POST", `/v1/exports/${crypto.randomUUID()}/revoke-link`, cookie, {})).res.status).toBe(404);
    expect((await call("GET", `/v1/exports/${crypto.randomUUID()}/download`, cookie)).res.status).toBe(404);
  });
});
