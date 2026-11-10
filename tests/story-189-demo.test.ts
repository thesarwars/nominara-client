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

describe("STORY-189 demo backend: the taxonomy and the category override carry the served shapes", () => {
  it("STORY-189 (91): the taxonomy rows carry slug, name, parent and description", async () => {
    const { json } = await call("GET", "/v1/business-categories", await signIn());
    expect(json.data.categories.length).toBeGreaterThan(5);
    expect(json.data.categories[0]).toEqual({ slug: expect.any(String), name: expect.any(String), parent_slug: expect.anything(), parent_name: expect.anything(), description: expect.any(String) });
  });

  it("STORY-189 AC2: an override outside the taxonomy is a 422 validation_failed naming fields.category.value; a valid one is held", async () => {
    const cookie = await signIn();
    const { json: list } = await call("GET", "/v1/projects", cookie);
    const id = list.data.find((p: { slug: string }) => p.slug === "zendesk-service-hub").id;
    const bad = await call("POST", `/v1/projects/${id}/discovery/confirm`, cookie, { fields: { category: { decision: "override", value: "not_a_category" } } });
    expect(bad.res.status).toBe(422);
    expect(bad.json.error).toMatchObject({ code: "validation_failed", details: { issues: [{ path: ["fields", "category", "value"] }] } });
    const good = await call("POST", `/v1/projects/${id}/discovery/confirm`, cookie, { fields: { category: { decision: "override", value: "analytics" } } });
    expect(good.res.status).toBe(200);
    expect(good.json.data.fields.category).toMatchObject({ value: "analytics", confidence: 1 });
    expect(good.json.data.low_confidence_fields).not.toContain("category");
  });

  it("STORY-189 AC2: creating a project with an unknown category_slug is a 422 naming category_slug", async () => {
    const cookie = await signIn();
    const { res, json } = await call("POST", "/v1/projects", cookie, { root_url: "https://acme.example.com", category_slug: "nope" });
    expect(res.status).toBe(422);
    expect(json.error.details.issues[0].path).toEqual(["category_slug"]);
  });
});
