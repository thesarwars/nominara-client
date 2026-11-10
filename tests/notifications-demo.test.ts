// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";

/** STORY-068 — the demo backend answers the documented notification endpoints with the API's shapes and per-user read state. */
const BASE = "http://demo.nominara.internal";
async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(
    new Request(`${BASE}${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }),
  );
  return { res, json: res.status === 204 ? null : await res.json() };
}
async function signIn() {
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

describe("STORY-068 · demo notifications", () => {
  it("lists the inbox in the documented envelope with an unread count, and reads per user", async () => {
    const cookie = await signIn();
    const { res, json } = await call("GET", `/v1/workspaces/${DEMO_WORKSPACE_ID}/notifications`, cookie);
    expect(res.status).toBe(200);
    expect(Array.isArray(json.data.notifications)).toBe(true);
    expect(json.data.notifications.length).toBeGreaterThan(0);
    expect(json.pagination).toMatchObject({ has_more: expect.any(Boolean) });
    const before = json.data.unread_count as number;
    const first = json.data.notifications.find((n: { read: boolean }) => !n.read);
    const read = await call("POST", `/v1/workspaces/${DEMO_WORKSPACE_ID}/notifications/${first.id as string}/read`, cookie);
    expect(read.json.data).toMatchObject({ id: first.id, unread_count: before - 1 });
    const all = await call("POST", `/v1/workspaces/${DEMO_WORKSPACE_ID}/notifications/read-all`, cookie);
    expect(all.json.data.unread_count).toBe(0);
    const prefs = await call("PATCH", `/v1/workspaces/${DEMO_WORKSPACE_ID}/notification-preferences`, cookie, { digest_cadence: "daily" });
    expect(prefs.json.data).toEqual({ digest_cadence: "daily", is_default: false, sentiment_alerts: true });
  });

  it("another workspace's inbox is a 404", async () => {
    const cookie = await signIn();
    const { res } = await call("GET", "/v1/workspaces/not-mine/notifications", cookie);
    expect(res.status).toBe(404);
  });
});
