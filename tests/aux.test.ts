// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}

async function session() {
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const projects = (await call("GET", "/v1/projects", cookie)).json.data as { id: string; slug: string }[];
  return { cookie, hub: projects.find((p) => p.slug === "hubspot-crm")!, zen: projects.find((p) => p.slug === "zendesk-service-hub")! };
}

describe("AUX Health (page-inventory §10)", () => {
  it("scores by the published formula, caps at 72 on a critical crawler failure and names excluded rules", async () => {
    const { cookie, hub, zen } = await session();
    const [a] = (await call("GET", `/v1/projects/${hub.id}/aux-audits?limit=1`, cookie)).json.data;
    const weighted = a.categories.reduce((s: number, c: { weight: number; subscore: number }) => s + c.weight * c.subscore, 0);
    expect(a.aux_score).toBeCloseTo(weighted, 0);
    expect(a.capped).toBe(false);
    expect(a.delta).toBeGreaterThan(0);
    const summary = (await call("GET", `/v1/workspaces/${DEMO_WORKSPACE_ID}/summary`, cookie)).json.data;
    expect(summary.projects.find((p: { id: string }) => p.id === hub.id).aux_score_current).toBe(a.aux_score);

    const [z] = (await call("GET", `/v1/projects/${zen.id}/aux-audits?limit=1`, cookie)).json.data;
    expect(z.capped).toBe(true);
    expect(z.aux_score).toBeLessThanOrEqual(72);
    expect(z.scope).toBe("public_surface");
    expect(z.excluded_rules.length).toBeGreaterThan(0);

    const rq = (await call("GET", `/v1/projects/${zen.id}/rendering-quality`, cookie)).json.data;
    expect(rq.blended.attributes.find((x: { attribute: string }) => x.attribute === "price").cause.rule_code).toBe("AUX-R-012");
  });

  it("never lets a client resolve a finding; won't-fix needs a reason; re-audit echoes the exact price", async () => {
    const { cookie, hub, zen } = await session();
    const findings = (await call("GET", `/v1/projects/${hub.id}/aux-findings`, cookie)).json.data;
    const f = findings.find((x: { status: string }) => x.status === "open");
    expect((await call("PATCH", `/v1/aux-findings/${f.finding_id}`, cookie, { status: "resolved" })).res.status).toBe(422);
    expect((await call("PATCH", `/v1/aux-findings/${f.finding_id}`, cookie, { status: "wont_fix" })).res.status).toBe(400);
    const wf = (await call("PATCH", `/v1/aux-findings/${f.finding_id}`, cookie, { status: "wont_fix", reason: "Legacy page, removed next quarter" })).json.data;
    expect(wf.wont_fix.reason).toBe("Legacy page, removed next quarter");
    expect(wf.resurfaces_at).toBeTruthy(); // not served by the API (AuxFindingExtras): the demo keeps the review date

    const [before] = (await call("GET", `/v1/projects/${hub.id}/aux-audits?limit=1`, cookie)).json.data;
    const preview = (await call("POST", `/v1/projects/${hub.id}/aux-audits/preview`, cookie, { scope: "key_pages" })).json.data;
    const price = preview.credits;
    expect(preview).toMatchObject({ credits_charged: 0 });
    expect(price).toBe(before.manual_price.credits);
    expect((await call("POST", `/v1/projects/${hub.id}/aux-audits`, cookie, { scope: "key_pages" }, { "X-Nominara-Confirmed-Credits": String(price + 1) })).res.status).toBe(409);
    const wallet = (await call("GET", "/v1/billing/wallet", cookie)).json.data.available;
    const triggered = await call("POST", `/v1/projects/${hub.id}/aux-audits`, cookie, { scope: "key_pages" }, { "X-Nominara-Confirmed-Credits": String(price) });
    expect(triggered.res.status).toBe(202);
    expect(triggered.json.data).toMatchObject({ trigger: "manual", credits_charged: price, credits_refunded: 0 });
    const [after] = (await call("GET", `/v1/projects/${hub.id}/aux-audits?limit=1`, cookie)).json.data;
    expect(after).toMatchObject({ trigger: "manual", credits_charged: price, audit_id: triggered.json.data.audit_id });
    expect(after.aux_score).toBeGreaterThan(before.aux_score);
    expect((await call("GET", "/v1/billing/wallet", cookie)).json.data.available).toBe(wallet - price);

    const t = await call("POST", `/v1/aux-findings/${findings.find((x: { status: string; task_id: string | null; finding_id: string }) => x.status === "open" && !x.task_id && x.finding_id !== f.finding_id).finding_id}/create-task`, cookie, {});
    expect(t.res.status).toBe(201);
    // The served task shape (contract ServedTask): `source` is the kind string, not the demo's rich object.
    expect(t.json.data).toMatchObject({ source: "aux", origin: "auto", status: "todo" });

    await call("POST", `/v1/projects/${zen.id}/domain-verification`, cookie, { method: "dns_txt" });
    const first = (await call("POST", `/v1/projects/${zen.id}/domain-verification/check`, cookie, { method: "dns_txt" })).json.data;
    expect(first).toMatchObject({ verified: false, failure_reason: "record_absent" });
    await call("POST", `/v1/projects/${zen.id}/domain-verification/check`, cookie, { method: "dns_txt" });
    expect((await call("GET", `/v1/projects/${zen.id}/domain-verification`, cookie)).json.data).toMatchObject({ verified: true, audit_scope: "full" });
  });
});
