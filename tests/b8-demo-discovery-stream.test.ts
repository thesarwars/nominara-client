// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/** STORY-195 AC6: the demo's discovery is written as it is found, as the API's is: the brand name first, the category later, then `completed`. */
let demoFetch: typeof import("@/lib/demo/backend").demoFetch;
async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}
let cookie: string;
let id: string;
beforeEach(async () => {
  delete (globalThis as { __nominaraDemo?: unknown }).__nominaraDemo;
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  demoFetch = (await import("@/lib/demo/backend")).demoFetch;
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
  cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  id = (await call("POST", "/v1/projects", cookie, { root_url: "https://acme.example.com" })).json.data.project_id;
});
afterEach(() => vi.useRealTimers());
const read = async () => (await call("GET", `/v1/projects/${id}/discovery`, cookie)).json.data;

describe("STORY-195 AC6: the demo writes discovery fields as they are found", () => {
  it("shows no field at first, then the brand name, then the category, then completes", async () => {
    let d = await read();
    expect(d).toMatchObject({ discovery_status: "running", fields: {}, low_confidence_fields: [] });
    await vi.advanceTimersByTimeAsync(3000);
    d = await read();
    expect(d.discovery_status).toBe("running");
    expect(Object.keys(d.fields)).toEqual(["brand_name"]);
    expect(d.fields.brand_name).toMatchObject({ confidence: 0.94, source: "Organization schema" });
    await vi.advanceTimersByTimeAsync(3000);
    d = await read();
    expect(Object.keys(d.fields)).toEqual(["brand_name", "category"]);
    expect(d.low_confidence_fields).toEqual(["category"]);
    expect(d.discovery_status).toBe("running");
    await vi.advanceTimersByTimeAsync(3000);
    expect((await read()).discovery_status).toBe("completed");
  });

  it("a confirmation during the pass is accepted and survives the pass: the machine's confidence stays and it is not an edit", async () => {
    await vi.advanceTimersByTimeAsync(6000);
    const c = await call("POST", `/v1/projects/${id}/discovery/confirm`, cookie, { fields: { category: { decision: "accept" } } });
    expect(c.res.status).toBe(200);
    await vi.advanceTimersByTimeAsync(4000);
    const d = await read();
    expect(d.discovery_status).toBe("completed");
    expect(d.low_confidence_fields).toEqual([]);
    expect(d.fields.category).toMatchObject({ confidence: 0.52, source: "text classification" });
    expect(d.fields.category.user_edited).toBeUndefined();
  });

  it("an override is the operator's own value: confidence 1 and user_edited true", async () => {
    await vi.advanceTimersByTimeAsync(6000);
    const slug = (await call("GET", "/v1/business-categories", cookie)).json.data.categories[0].slug;
    await call("POST", `/v1/projects/${id}/discovery/confirm`, cookie, { fields: { category: { decision: "override", value: slug } } });
    const d = await read();
    expect(d.fields.category).toMatchObject({ value: slug, confidence: 1, user_edited: true });
  });
});
