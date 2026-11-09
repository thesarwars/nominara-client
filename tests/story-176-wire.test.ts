import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-176 (decision 91): the benchmark is a typed GET /v1/projects/{id}/benchmark. Shape read from contracts/projects/project-benchmark.schema.ts. */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string> } } };
const calls: Call[] = [];
let data: unknown = {};
const rec = (method: string) => async (path: string, init?: Call["init"]) => {
  calls.push({ method, path, init });
  return { data: { data }, response: new Response(null, { status: 200 }) };
};
vi.mock("@/lib/api/transport", async (orig) => ({ ...(await orig<typeof import("@/lib/api/transport")>()), client: async () => ({ GET: rec("GET") }) }));

import * as projects from "@/lib/api/projects";

beforeEach(() => {
  calls.length = 0;
});

describe("STORY-176 wire", () => {
  it("STORY-176 (91): getProjectBenchmark is a typed GET with the project id, and keeps engines: null as null", async () => {
    data = { project_id: "p1", category_slug: "crm", engines: null };
    const r = await projects.getProjectBenchmark("p1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/projects/{id}/benchmark", init: { params: { path: { id: "p1" } } } });
    expect(r).toMatchObject({ ok: true, data: { category_slug: "crm", engines: null } });
  });
});
