// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}

async function session() {
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const projects = (await call("GET", "/v1/projects", cookie)).json.data as { id: string; slug: string }[];
  return { cookie, hub: projects.find((p) => p.slug === "hubspot-crm")!, zen: projects.find((p) => p.slug === "zendesk-service-hub")! };
}

describe("GEO Insights (page-inventory §9, product-spec §16)", () => {
  it("states evidence, withholds below the minimum and ends every analysis in a task or a verdict", async () => {
    const { cookie, hub, zen } = await session();
    const digest = (await call("GET", `/v1/projects/${hub.id}/geo-insights`, cookie)).json.data;
    expect(digest.analyses.map((a: { code: string }) => a.code)).toEqual(["A1", "A2", "A3", "A4", "A5", "A6", "A7"]);
    expect(digest.analyses.find((a: { slug: string }) => a.slug === "freshness").status).toBe("post_launch");
    for (const a of digest.analyses) {
      expect(a.evidence.cells).toBeGreaterThan(0);
      if (a.status === "ready") expect(["action", "no_action"]).toContain(a.verdict);
    }

    const thin = (await call("GET", `/v1/projects/${zen.id}/geo-insights/divergence`, cookie)).json.data;
    expect(thin.summary.status).toBe("insufficient");
    expect(thin.summary.score).toBeNull();
    expect(thin.detail).toBeNull();

    const div = (await call("GET", `/v1/projects/${hub.id}/geo-insights/divergence`, cookie)).json.data;
    const create = div.actions.find((a: { task_title: string | null }) => a.task_title);
    expect(create.engines.length).toBeGreaterThan(0);
    await call("POST", `/v1/projects/${hub.id}/tasks`, cookie, { title: create.task_title, source: { type: "geo", label: "A4", href: null } });
    const again = (await call("GET", `/v1/projects/${hub.id}/geo-insights/divergence`, cookie)).json.data;
    expect(again.actions.find((a: { label: string }) => a.label === create.label).task_id).toBeTruthy();
  });

  it("alignment: pending first, evidence on every node, modeled estimate, free recompute, reviewed patches, no generation, severity never sent as a value", async () => {
    const { cookie, hub, zen } = await session();
    const a1 = (await call("GET", `/v1/projects/${hub.id}/geo-insights/alignment`, cookie)).json.data;
    const page = a1.detail.pages[0];
    const walletBefore = (await call("GET", "/v1/billing/wallet", cookie)).json.data.available;
    const opened = await call("POST", "/v1/geo/alignment", cookie, { project_id: hub.id, target_url: page.target_url, prompt_cluster_id: page.cluster_id });
    expect(opened.res.status).toBe(202);
    expect(opened.json.data).toMatchObject({ status: "pending", credits_charged: 0 });
    const id = opened.json.data.session_id;
    expect(opened.json.data.poll_url).toBe(`/v1/geo/alignment/${id}`);
    const pend = (await call("GET", `/v1/geo/alignment/${id}`, cookie)).json.data;
    expect(pend.status).toBe("pending");
    expect(pend.alignment).toEqual({ baseline: null, current: null, target_band: null, percentile_vs_cited_docs: null });
    expect(pend.recommendations).toEqual([]);
    expect((await call("PATCH", `/v1/geo/alignment/${id}`, cookie, { draft_content_md: "x" })).res.status).toBe(409);

    const open = (await call("GET", `/v1/geo/alignment/${id}`, cookie)).json.data;
    expect(open.status).toBe("ready");
    expect(open.draft_status).toBeNull();
    expect(open.anti_filler_policy.generation).toBe("disabled");
    expect(open.projection).toMatchObject({ method: "additive_blend_estimate", confidence: "modeled", diminishing_returns_factor: 0.85 });
    for (const r of open.recommendations) {
      expect(r.guardrail).toBe("phrase_only");
      expect(r.severity).toBeNull();
      expect(r.evidence.length).toBeGreaterThan(0);
      if (["compliance", "metric", "pricing_term"].includes(r.node_type)) expect(r.requires_human_review).toBe(true);
    }
    expect((await call("POST", `/v1/geo/alignment/${id}/patch`, cookie, {})).res.status).toBe(409);

    const saved = (await call("PATCH", `/v1/geo/alignment/${id}`, cookie, { draft_content_md: "# Acme\n## Security\nSOC 2 Type II attested.\n" })).json.data;
    expect(saved.draft_status).toBe("pending");
    const edited = (await call("GET", `/v1/geo/alignment/${id}`, cookie)).json.data;
    expect(edited.draft_status).toBe("ready");
    expect(edited.alignment.current).toBeGreaterThan(edited.alignment.baseline);
    expect(edited.coverage.present_nodes).toBeGreaterThan(open.coverage.present_nodes);
    const patch = (await call("POST", `/v1/geo/alignment/${id}/patch`, cookie, {})).json.data;
    expect(patch.requires_human_review).toBe(true);
    expect(patch.preconditions[0].value).toMatch(/^sha256:/);
    expect(patch).toMatchObject({ free: true, credits_charged: 0 });
    expect((await call("GET", "/v1/billing/wallet", cookie)).json.data.available).toBe(walletBefore);
    expect((await call("POST", "/v1/geo/alignment", cookie, { project_id: hub.id, target_url: page.target_url, prompt_cluster_id: "00000000-0000-4000-8000-000000000000" })).res.status).toBe(422);

    const zpage = (await call("GET", `/v1/projects/${zen.id}/geo-insights/alignment`, cookie)).json.data.detail.pages[0];
    const zid = (await call("POST", "/v1/geo/alignment", cookie, { project_id: zen.id, target_url: zpage.target_url, prompt_cluster_id: zpage.cluster_id })).json.data.session_id;
    await call("GET", `/v1/geo/alignment/${zid}`, cookie);
    const low = (await call("GET", `/v1/geo/alignment/${zid}`, cookie)).json.data;
    expect(low.low_confidence).toBe(true);
    expect(low.recommendations.every((r: { priority_rank: number }) => r.priority_rank <= 3)).toBe(true);
  });
});
