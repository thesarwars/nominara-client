// @vitest-environment node
import { describe, expect, it } from "vitest";
import { METRIC_COPY } from "@/lib/copy/metrics";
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

  it("alignment: evidence on every node, modeled projection, free recompute, reviewed patches, no generation", async () => {
    const { cookie, hub, zen } = await session();
    const a1 = (await call("GET", `/v1/projects/${hub.id}/geo-insights/alignment`, cookie)).json.data;
    const page = a1.detail.pages[0];
    const walletBefore = (await call("GET", "/v1/billing/wallet", cookie)).json.data.available;
    const open = (await call("POST", "/v1/geo/alignment", cookie, { project_id: hub.id, target_url: page.target_url })).json.data;
    expect(open.anti_filler_policy.generation).toBe("disabled");
    expect(open.projection).toMatchObject({ method: "additive_blend_estimate", confidence: "modeled", caveat: METRIC_COPY.projected_gain_caveat });
    for (const r of open.recommendations) {
      expect(["phrase_only", "structure_only"]).toContain(r.guardrail);
      if (r.kind === "semantic_node") expect(r.evidence.length).toBeGreaterThan(0);
      if (["compliance", "metric", "pricing_term"].includes(r.node_type)) expect(r.requires_human_review).toBe(true);
    }
    const draft = `${open.content.source_md}\n## Security\nSOC 2 Type II attested.\n`;
    const edited = (await call("PATCH", `/v1/geo/alignment/${open.alignment_id}`, cookie, { draft_content_md: draft })).json.data;
    expect(edited.alignment.current).toBeGreaterThan(edited.alignment.baseline);
    expect(edited.coverage.present_nodes).toBeGreaterThan(open.coverage.present_nodes);
    const patch = (await call("POST", `/v1/geo/alignment/${open.alignment_id}/patch`, cookie, {})).json.data;
    expect(patch.requires_human_review).toBe(true);
    expect(patch.precondition.value).toMatch(/^sha256:/);
    expect((await call("GET", "/v1/billing/wallet", cookie)).json.data.available).toBe(walletBefore);

    const zpage = (await call("GET", `/v1/projects/${zen.id}/geo-insights/alignment`, cookie)).json.data.detail.pages[0];
    const low = (await call("POST", "/v1/geo/alignment", cookie, { project_id: zen.id, target_url: zpage.target_url })).json.data;
    expect(low.low_confidence).toBe(true);
    expect(low.recommendations.every((r: { priority_rank: number }) => r.priority_rank <= 3)).toBe(true);
  });
});
