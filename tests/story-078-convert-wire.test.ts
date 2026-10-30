// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

// STORY-078: POST /v1/tools/runs/{id}/convert requires an Idempotency-Key. The wrapper must put the caller's key on the
// wire unchanged, and the demo backend (which stands in for the API) must refuse a request without one.
const POST = vi.fn(async () => ({ data: { data: {} }, response: new Response("{}") }));
vi.mock("@/lib/api/transport", () => ({
  client: async () => ({ POST }),
  settle: async (p: Promise<unknown>) => p,
  params: (path: Record<string, string>) => ({ params: { path } }),
  pending: vi.fn(),
  idempotencyKey: (p: string) => p,
}));

describe("STORY-078 convert wire contract", () => {
  it("STORY-078 AC-convert-3: convertRun sends the caller's Idempotency-Key header as given", async () => {
    const { convertRun } = await import("@/lib/api/tools");
    await convertRun("run-1", { name: "Acme", root_url: "https://acme.test" }, "convert-run-1-abc");
    expect(POST).toHaveBeenCalledWith("/v1/tools/runs/{id}/convert", expect.objectContaining({ headers: { "Idempotency-Key": "convert-run-1-abc" }, body: { name: "Acme", root_url: "https://acme.test" } }));
  });

  it("STORY-078 AC-convert-4: the demo backend rejects a convert with no key, and a replayed conversion reports already_converted", async () => {
    const call = (path: string, cookie: string, body: unknown, headers: Record<string, string> = {}) =>
      demoFetch(new Request(`http://demo.nominara.internal${path}`, { method: "POST", headers: { cookie, "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
    const login = await call("/v1/auth/otp/verify", "", { email: DEMO_EMAIL, code: "12345678" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const list = (await (await demoFetch(new Request("http://demo.nominara.internal/v1/tools/runs", { headers: { cookie } }))).json()).data as { id: string }[];
    const id = list[0]!.id;
    const missing = await call(`/v1/tools/runs/${id}/convert`, cookie, {});
    expect(missing.status).toBe(400);
    const ok = await call(`/v1/tools/runs/${id}/convert`, cookie, { name: "Converted Co", root_url: "https://converted.test" }, { "idempotency-key": "k1" });
    expect(ok.status).toBe(200);
    const first = (await ok.json()).data;
    expect(first.already_converted).toBe(false);
    const again = (await (await call(`/v1/tools/runs/${id}/convert`, cookie, {}, { "idempotency-key": "k2" })).json()).data;
    expect(again).toMatchObject({ already_converted: true, project_id: first.project_id });
  });
});
