// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";
import { serverRangeProblems, serverTopicProblem } from "@/lib/filters/custom-range";
import { analyticsQuery } from "@/lib/query/analytics-query";
import { DEFAULT_FILTERS, filtersToQuery, parseFilters } from "@/lib/stores/useFilterStore";

/** STORY-090 AC8: the topic-cluster multi-select. The selection travels in the address, in the request, and a refusal is read by the field it names. */
describe("STORY-090 AC8: topics in the address and the request", () => {
  it("AC8: a topic selection round-trips through the URL, so a copied link opens the same view", () => {
    const q = filtersToQuery({ ...DEFAULT_FILTERS, topics: ["t-pricing", "t-support"] });
    expect(q.toString()).toBe("tf=30d&topics=t-pricing%2Ct-support");
    expect(parseFilters(q)).toMatchObject({ topics: ["t-pricing", "t-support"] });
  });

  it("AC8: the analytics query carries `topics` as a comma-joined list only when topics are selected (none = all, nothing sent)", () => {
    expect(analyticsQuery({ ...DEFAULT_FILTERS, topics: ["a", "b"] })).toMatchObject({ topics: "a,b" });
    expect(Object.keys(analyticsQuery(DEFAULT_FILTERS))).not.toContain("topics");
  });

  it("AC8: the API's 400 names `topics` in details.issues[0].path; the reason is read for that field and is not mistaken for a range problem", () => {
    const details = { issues: [{ path: ["topics"], message: "unknown topic id" }] };
    expect(serverTopicProblem(details)).toBe("unknown topic id");
    expect(serverRangeProblems(details)).toEqual({});
    expect(serverTopicProblem({ issues: [{ path: ["from"], message: "x" }] })).toBeUndefined();
    expect(serverTopicProblem(undefined)).toBeUndefined();
  });
});

const BASE = "http://demo.nominara.internal";
async function call(path: string, cookie: string) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { headers: { cookie } }));
  return { res, json: await res.json() };
}
const signIn = async () => (await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }))).headers.get("set-cookie")!.split(";")[0]!;

describe("STORY-090 AC8: the demo backend honours topics as the API does", () => {
  it("AC8: a topic selection changes the scorecards and the growth map; an unknown id is a 400 on `topics` for both routes", async () => {
    const cookie = await signIn();
    const { json: list } = await call("/v1/projects", cookie);
    const id = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm").id;
    const topics = (await call(`/v1/projects/${id}/topics`, cookie)).json.data.topics as { topic_id: string }[];
    const one = topics[0]!.topic_id;
    const all = await call(`/v1/projects/${id}/scorecards?timeframe=30d`, cookie);
    const some = await call(`/v1/projects/${id}/scorecards?timeframe=30d&topics=${one}`, cookie);
    expect(some.res.status).toBe(200);
    expect(some.json.data.blended.measured_cells).not.toBe(all.json.data.blended.measured_cells);
    expect((await call(`/v1/projects/${id}/growth-map?timeframe=30d&topics=${one}`, cookie)).res.status).toBe(200);
    for (const route of ["scorecards", "growth-map"]) {
      const bad = await call(`/v1/projects/${id}/${route}?timeframe=30d&topics=${one},not-a-topic`, cookie);
      expect(bad.res.status).toBe(400);
      expect(bad.json.error.code).toBe("validation_failed");
      expect(bad.json.error.details.issues[0].path).toEqual(["topics"]);
    }
    const many = Array.from({ length: 51 }, (_, i) => `x${i}`).join(",");
    expect((await call(`/v1/projects/${id}/scorecards?timeframe=30d&topics=${many}`, cookie)).json.error.details.issues[0].path).toEqual(["topics"]);
  });

  it("AC8: the competitor panel takes `topics` as the scorecards do: a known id is 200, an unknown or foreign id is a 400 on `topics`", async () => {
    const cookie = await signIn();
    const { json: list } = await call("/v1/projects", cookie);
    const id = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm").id;
    const topics = (await call(`/v1/projects/${id}/topics`, cookie)).json.data.topics as { topic_id: string }[];
    expect((await call(`/v1/projects/${id}/competitors/panel?timeframe=30d&topics=${topics[0]!.topic_id}`, cookie)).res.status).toBe(200);
    const bad = await call(`/v1/projects/${id}/competitors/panel?timeframe=30d&topics=${topics[0]!.topic_id},not-a-topic`, cookie);
    expect(bad.res.status).toBe(400);
    expect(bad.json.error.details.issues[0].path).toEqual(["topics"]);
  });
});
