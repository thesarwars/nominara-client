import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";
import { state } from "@/lib/demo/state";

async function call(method: string, path: string, cookie?: string, body?: unknown, ua?: string) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(ua ? { "user-agent": ua } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json().catch(() => null) };
}
async function signIn(ua?: string) {
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" }, ua);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}
const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

describe("STORY-096: demo /v1/me/sessions", () => {
  it("STORY-096 AC4-demo: lists the caller's own sessions with parsed browser, OS, device and a current marker; never the raw agent or an IP", async () => {
    const mine = await signIn(CHROME_MAC);
    const { res, json } = await call("GET", "/v1/me/sessions", mine);
    expect(res.status).toBe(200);
    const rows = json.data as Array<Record<string, unknown>>;
    expect(rows.length).toBeGreaterThanOrEqual(3); // this one plus the two seeded other devices
    expect(rows.filter((r) => r.current)).toHaveLength(1);
    expect(rows.find((r) => r.current)).toMatchObject({ browser: "Chrome", os: "macOS", device_type: "desktop" });
    expect(JSON.stringify(json)).not.toMatch(/Mozilla|ip_address|"ip"/);
    expect(json.pagination).toMatchObject({ has_more: false });
  });

  it("STORY-096 AC7-demo: DELETE needs a fresh step-up (401 with methods), ends another session, and an unknown id is 404", async () => {
    const mine = await signIn(CHROME_MAC);
    const rows = (await call("GET", "/v1/me/sessions", mine)).json.data as Array<{ id: string; current: boolean }>;
    const other = rows.find((r) => !r.current)!;
    for (const sess of state().sessions.values()) sess.strongAt = Date.now() - 60 * 60_000;
    const stale = await call("DELETE", `/v1/me/sessions/${other.id}`, mine);
    expect(stale.res.status).toBe(401);
    expect(stale.json.error).toMatchObject({ code: "step_up_required", details: { methods: ["webauthn", "email_otp"] } });
    for (const sess of state().sessions.values()) sess.strongAt = Date.now();
    expect((await call("DELETE", `/v1/me/sessions/${other.id}`, mine)).res.status).toBe(200);
    expect((await call("DELETE", `/v1/me/sessions/${other.id}`, mine)).res.status).toBe(404);
    const after = (await call("GET", "/v1/me/sessions", mine)).json.data as Array<{ id: string }>;
    expect(after.some((r) => r.id === other.id)).toBe(false);
  });

  it("STORY-096 AC7-demo: revoking the current session signs this browser out (cookie cleared, session gone)", async () => {
    const mine = await signIn(CHROME_MAC);
    const cur = ((await call("GET", "/v1/me/sessions", mine)).json.data as Array<{ id: string; current: boolean }>).find((r) => r.current)!;
    const r = await call("DELETE", `/v1/me/sessions/${cur.id}`, mine);
    expect(r.res.status).toBe(200);
    expect(r.res.headers.get("set-cookie")).toMatch(/Max-Age=0|Expires=/i);
    expect((await call("GET", "/v1/me/sessions", mine)).res.status).toBe(401);
  });

  it("STORY-096 AC4-demo-stable: the list is the seeded devices plus this one session; signing in again never grows it", async () => {
    const first = await signIn(CHROME_MAC);
    const a = (await call("GET", "/v1/me/sessions", first)).json.data as Array<{ id: string; current: boolean }>;
    await signIn(CHROME_MAC);
    await signIn(CHROME_MAC);
    const last = await signIn(CHROME_MAC);
    const b = (await call("GET", "/v1/me/sessions", last)).json.data as Array<{ id: string; current: boolean; browser: string | null }>;
    expect(b).toHaveLength(a.length);
    expect(b.filter((r) => r.current)).toHaveLength(1);
    expect(a.filter((r) => !r.current).map((r) => r.id)).toEqual(b.filter((r) => !r.current).map((r) => r.id)); // the same seeded rows
  });

  it("STORY-096 AC4-demo-stable: every seeded user has a stable set; Northwind has its own one device", async () => {
    const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "northwind@nominara.test", code: "12345678" }) }));
    const nw = r.headers.get("set-cookie")!.split(";")[0]!;
    const rows = (await call("GET", "/v1/me/sessions", nw)).json.data as Array<{ current: boolean }>;
    expect(rows).toHaveLength(2);
  });
});
