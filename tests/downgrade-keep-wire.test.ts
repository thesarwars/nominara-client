// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { KEEP_VIEW, P, Q } from "./helpers/downgrade-keep";

/** STORY-077 D2 (client): the keep-choice routes go through the typed client; observed through a fetch spy. */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-01T00:00:00Z" };
const seen: { method: string; path: string; body: unknown }[] = [];
const fetchSpy = vi.fn(async (req: Request) => {
  const text = req.method === "GET" ? "" : await req.text();
  seen.push({ method: req.method, path: new URL(req.url).pathname, body: text ? JSON.parse(text) : undefined });
  return new Response(JSON.stringify({ data: KEEP_VIEW, meta }), { status: 200, headers: { "content-type": "application/json" } });
});
beforeEach(() => {
  seen.length = 0;
  vi.stubGlobal("fetch", fetchSpy);
  vi.resetModules();
});

describe("STORY-077 D2 wire: the keep-choice routes", () => {
  it("getDowngradeKeep GETs /v1/billing/subscription/change/keep", async () => {
    const { getDowngradeKeep } = await import("@/lib/api/settings");
    const r = await getDowngradeKeep();
    expect(seen.at(-1)).toMatchObject({ method: "GET", path: "/v1/billing/subscription/change/keep" });
    expect(r.ok && r.data.limits.projects).toBe(1);
  });

  it("setDowngradeKeep PUTs exactly {project_ids, prompt_ids}", async () => {
    const { setDowngradeKeep } = await import("@/lib/api/settings");
    await setDowngradeKeep({ project_ids: [P.a], prompt_ids: [Q.a1] });
    expect(seen.at(-1)).toEqual({ method: "PUT", path: "/v1/billing/subscription/change/keep", body: { project_ids: [P.a], prompt_ids: [Q.a1] } });
  });
});
