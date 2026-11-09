import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-189 (decision 91): the taxonomy is a typed GET /v1/business-categories; a category override is the served confirm-discovery override decision. Shapes read from contracts/projects/business-categories.schema.ts and confirm-discovery-request.schema.ts. */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string> }; body?: unknown } };
const calls: Call[] = [];
let data: unknown = {};
const rec = (method: string) => async (path: string, init?: Call["init"]) => {
  calls.push({ method, path, init });
  return { data: { data }, response: new Response(null, { status: 200 }) };
};
vi.mock("@/lib/api/transport", async (orig) => ({ ...(await orig<typeof import("@/lib/api/transport")>()), client: async () => ({ GET: rec("GET"), POST: rec("POST") }) }));

import * as categories from "@/lib/api/categories";
import * as projects from "@/lib/api/projects";

beforeEach(() => {
  calls.length = 0;
});

describe("STORY-189 wire", () => {
  it("STORY-189 (91): listBusinessCategories is a typed GET and returns the category rows", async () => {
    data = { categories: [{ slug: "crm", name: "CRM software", parent_slug: "software", parent_name: "Software", description: "x" }] };
    const r = await categories.listBusinessCategories();
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/business-categories" });
    expect(r).toMatchObject({ ok: true, data: [{ slug: "crm", parent_name: "Software" }] });
  });

  it("STORY-189 (91): changing the category sends the override decision with the slug as value", async () => {
    data = {};
    await projects.confirmDiscovery("p1", { category: { decision: "override", value: "payments" } });
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/projects/{id}/discovery/confirm", init: { params: { path: { id: "p1" } }, body: { fields: { category: { decision: "override", value: "payments" } } } } });
  });
});
