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

describe("STORY-195 demo backend: the fingerprint carries the served shape", () => {
  it("STORY-195 (87b): a reading is complete with suggestions that each carry a confidence, credits_charged 0", async () => {
    const { json } = await call("POST", "/v1/projects/fingerprint", await signIn(), { root_url: "https://acme.test" });
    expect(json.data).toMatchObject({ root_url: "https://acme.test", status: "complete", reason: null, credits_charged: 0, not_derived: ["verticals"], verticals: [] });
    expect(json.data.category).toMatchObject({ value: expect.any(String), confidence: expect.any(Number) });
  });
  it("STORY-195 (87b): an unreachable site is an answer (status unavailable, a reason, no suggestion), not an error", async () => {
    const { res, json } = await call("POST", "/v1/projects/fingerprint", await signIn(), { root_url: "https://unreachable.test" });
    expect(res.status).toBe(200);
    expect(json.data).toMatchObject({ status: "unavailable", reason: "unreachable", category: null, platform: null, verticals: [] });
  });
});
