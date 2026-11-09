// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createNominaraClient } from "@nominara/client";

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined }), headers: async () => new Headers() }));

import { params, settle } from "@/lib/api/transport";

describe("settle on a bodiless success (STORY-110 disconnect)", () => {
  it("a real 204 from the typed client settles as ok with null data, not as a failure", async () => {
    const client = createNominaraClient({ baseUrl: "http://x.test", fetch: async () => new Response(null, { status: 204 }) });
    const r = await settle<null>(client.DELETE("/v1/integrations/gsc/{id}", params({ id: "c1" })));
    expect(r).toMatchObject({ ok: true, data: null });
  });

  it("a 404 is still a failure", async () => {
    const client = createNominaraClient({ baseUrl: "http://x.test", fetch: async () => Response.json({ error: { code: "not_found", message: "no", request_id: "r" } }, { status: 404 }) });
    const r = await settle<null>(client.DELETE("/v1/integrations/gsc/{id}", params({ id: "c1" })));
    expect(r).toMatchObject({ ok: false, status: 404 });
  });
});
