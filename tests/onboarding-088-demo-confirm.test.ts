// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}

describe("STORY-088 demo discovery confirm mirrors the API", () => {
  it("FR-ONB-05: rejects an unknown field and a confirmable field nothing was discovered for, and accepts a discovered one", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const projects = (await call("GET", "/v1/projects", cookie)).json.data as { id: string }[];
    const url = `/v1/projects/${projects[0]!.id}/discovery/confirm`;
    expect((await call("POST", url, cookie, { fields: { products: { decision: "accept" } } })).res.status).toBe(400);
    expect((await call("POST", url, cookie, { fields: { description: { decision: "accept" } } })).res.status).toBe(400);
    const ok = await call("POST", url, cookie, { fields: { category: { decision: "accept" } } });
    expect(ok.res.status).toBe(200);
    expect(ok.json.data.low_confidence_fields).not.toContain("category");
  });
});
