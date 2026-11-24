// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ARCHETYPE_KEYS, coverageHint, fillableArchetypes } from "@/lib/prompts/coverage-hint";

/** Decision 112(b): after a pass, archetypes the API reports `represented: false` are turned into what to add, in plain words. */
const cov = (represented: string[]) => ARCHETYPE_KEYS.map((a) => ({ intent_archetype: a as never, represented: represented.includes(a), variant_count: represented.includes(a) ? 1 : 0, used_anonymous_fallback: false }));
const THIN = ["alternatives", "objection_risk", "migration_switching", "support_quality"];

describe("coverageHint", () => {
  it("is null when every archetype is represented", () => {
    expect(coverageHint(cov([...ARCHETYPE_KEYS]))).toBeNull();
  });

  it("the Prompt Watch case (brand + category only): 11 missing, naming what would unlock them, most useful first", () => {
    const hint = coverageHint(cov(THIN))!;
    expect(hint.missing).toBe(11);
    expect(hint.needs.slice(0, 2)).toEqual(["size", "verticals"]);
    expect(hint.needs).toEqual(expect.arrayContaining(["personas", "integrations", "compliance", "capabilities"]));
    expect(hint.needs).not.toContain("competitors");
    expect(hint.text).toBe("11 question types need a fuller brand profile (company size, buyer roles and similar), which isn't editable yet.");
  });

  it("no coverage report: no hint", () => {
    expect(coverageHint(undefined)).toBeNull();
  });

  it("only what is missing is named", () => {
    const hint = coverageHint(cov(ARCHETYPE_KEYS.filter((a) => a !== "integration_capability")))!;
    expect(hint.text).toBe("1 question type needs a fuller brand profile (company size, buyer roles and similar), which isn't editable yet.");
  });

  it("nothing represented at all means the category is the gap", () => {
    const hint = coverageHint(cov([]))!;
    expect(hint.needs[0]).toBe("category");
    expect(hint.text).toBe("15 question types need more about your brand: add a category and competitors. Some also need a fuller brand profile (company size, buyer roles and similar), which isn't editable yet.");
  });

  it("an archetype outside the known set is ignored rather than guessed", () => {
    expect(coverageHint([...cov([...ARCHETYPE_KEYS]), { intent_archetype: "new_kind", represented: false, variant_count: 0, used_anonymous_fallback: false }] as never)).toBeNull();
  });
});

describe("fillableArchetypes (the demo backend's realistic coverage)", () => {
  it("category only fills the four the API fills", () => {
    expect(fillableArchetypes({ category: true })).toEqual(THIN);
  });
  it("no category fills only the brand-named objection", () => {
    expect(fillableArchetypes({ category: false })).toEqual(["objection_risk"]);
  });
  it("a vertical adds the segment- and vertical-based archetypes", () => {
    expect(fillableArchetypes({ category: true, verticals: true })).toEqual(expect.arrayContaining(["recommendation", "head_to_head", "vertical_fit", "buyer_shortlist"]));
  });
});

describe("demo backend · realistic coverage for a new project", () => {
  it("a project created with a category and nothing else gets the API's four archetypes, and the hint", async () => {
    const { demoFetch } = await import("@/lib/demo/backend");
    const { DEMO_EMAIL } = await import("@/lib/demo/seed");
    const BASE = "http://demo.nominara.internal";
    const signed = await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    const cookie = signed.headers.get("set-cookie")!.split(";")[0]!;
    const call = async (method: string, path: string, body?: unknown) =>
      (await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: body ? JSON.stringify(body) : undefined }))).json();
    const made = await call("POST", "/v1/projects", { root_url: "https://thin-coverage.example", category_slug: "crm" });
    const id = (made.data ?? made).project_id as string;
    const accepted = await call("POST", `/v1/projects/${id}/prompts/generate`, { batch_size: 1 });
    const { state } = await import("@/lib/demo/state");
    const g = state().generations.get((accepted.data ?? accepted).generation_batch_id)!;
    expect(g.result.coverage.filter((c) => c.represented).map((c) => c.intent_archetype)).toEqual(THIN);
    expect(coverageHint(g.result.coverage)!.missing).toBe(11);
  });
});
