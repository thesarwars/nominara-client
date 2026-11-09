// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

const BASE = "http://demo.nominara.internal";
async function call(method: string, path: string, cookie: string, body?: unknown) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}
const signIn = async () => (await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }))).headers.get("set-cookie")!.split(";")[0]!;
const idOf = async (cookie: string, slug: string) => (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === slug).id;

describe("STORY-176 demo backend: the benchmark carries the served shape", () => {
  it("STORY-176 (93): a published category answers whole-number percentiles, the band 20+, and sources with no weight", async () => {
    const cookie = await signIn();
    const { json } = await call("GET", `/v1/projects/${await idOf(cookie, "hubspot-crm")}/benchmark`, cookie);
    expect(json.data.category_slug).toBe("crm");
    expect(json.data.engines.length).toBeGreaterThan(0);
    for (const e of json.data.engines) {
      expect(Object.keys(e).sort()).toEqual(["engine_key", "median_aux_score", "median_visibility", "metric_date", "p25_visibility", "p75_visibility", "top_source_domains", "workspace_count_band"]);
      expect(e.workspace_count_band).toBe("20+");
      for (const k of ["median_visibility", "p25_visibility", "p75_visibility", "median_aux_score"]) expect(Number.isInteger(e[k])).toBe(true);
      for (const d of e.top_source_domains) expect(Object.keys(d)).toEqual(["domain"]);
    }
  });

  it("STORY-176 AC (null not zero): a category below the minimum answers engines: null, not [] and not zeros", async () => {
    const cookie = await signIn();
    const { json } = await call("GET", `/v1/projects/${await idOf(cookie, "stripe-payments")}/benchmark`, cookie);
    expect(json.data).toMatchObject({ category_slug: "payments", engines: null });
  });

  it("STORY-176 AC (no category): a project with no category answers category_slug: null and engines: null", async () => {
    const cookie = await signIn();
    const created = await call("POST", "/v1/projects", cookie, { root_url: "https://nocat.example.com" });
    const { json } = await call("GET", `/v1/projects/${created.json.data.project_id}/benchmark`, cookie);
    expect(json.data).toMatchObject({ category_slug: null, engines: null });
  });
});
