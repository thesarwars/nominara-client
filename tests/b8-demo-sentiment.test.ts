// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/** The demo's notification-preferences mirror the API (decision 96a): `sentiment_alerts` is on until the member turns it off, null returns to on, and the digest is untouched by it. */
async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}
describe("decision 96(a): the demo's sentiment_alerts", () => {
  it("is on by default, can be turned off alone, returns to on with null, and never changes the digest", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const ws = (await call("GET", "/v1/me", cookie)).json.data.active_workspace_id as string;
    const path = `/v1/workspaces/${ws}/notification-preferences`;
    const first = (await call("GET", path, cookie)).json.data;
    expect(first.sentiment_alerts).toBe(true);
    const off = await call("PATCH", path, cookie, { sentiment_alerts: false });
    expect(off.res.status).toBe(200);
    expect(off.json.data).toMatchObject({ sentiment_alerts: false, digest_cadence: first.digest_cadence, is_default: first.is_default });
    expect((await call("GET", path, cookie)).json.data.sentiment_alerts).toBe(false);
    await call("PATCH", path, cookie, { digest_cadence: "daily" });
    expect((await call("GET", path, cookie)).json.data).toMatchObject({ digest_cadence: "daily", sentiment_alerts: false });
    expect((await call("PATCH", path, cookie, { sentiment_alerts: null })).json.data.sentiment_alerts).toBe(true);
    expect((await call("PATCH", path, cookie, {})).res.status).toBe(400);
  });
});
