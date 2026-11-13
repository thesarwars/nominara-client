// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

const BASE = "http://demo.nominara.internal";
async function call(method: string, path: string, cookie: string) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie } }));
  return { res, json: await res.json() };
}
const signIn = async () => (await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }))).headers.get("set-cookie")!.split(";")[0]!;

describe("STORY-091 AC13 demo backend: prompt candidates carry the served shape", () => {
  it("STORY-091 AC13: a connected project offers its classic queries labelled 'real Google query', with measured impressions and clicks and no volume field", async () => {
    const cookie = await signIn();
    const { json: list } = await call("GET", "/v1/projects", cookie);
    const id = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm").id;
    const { res, json } = await call("GET", `/v1/projects/${id}/gsc/prompt-candidates?timeframe=30d`, cookie);
    expect(res.status).toBe(200);
    expect(json.data).toMatchObject({ connected: true, window_days: 30, frontier_note: expect.any(String), limits_note: expect.any(String) });
    expect(json.data.candidates.length).toBeGreaterThan(0);
    for (const c of json.data.candidates) expect(c).toEqual({ text: expect.any(String), source: "gsc_query", report: "classic", label: "real Google query", impressions: expect.any(Number), clicks: expect.any(Number) });
  });

  it("STORY-091 AC13: a project with no connection answers connected: false and no candidates, never invented ones", async () => {
    const cookie = await signIn();
    const { json: list } = await call("GET", "/v1/projects", cookie);
    const id = list.data.find((p: { slug: string }) => p.slug === "stripe-payments").id;
    const { json } = await call("GET", `/v1/projects/${id}/gsc/prompt-candidates`, cookie);
    expect(json.data).toMatchObject({ connected: false, health_status: null, candidates: [] });
  });
});
