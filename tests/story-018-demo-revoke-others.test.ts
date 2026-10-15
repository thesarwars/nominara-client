import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";
import { state } from "@/lib/demo/state";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json().catch(() => null) };
}
async function signIn() {
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  return cookie;
}

describe("STORY-018: demo POST /v1/me/sessions/revoke-others", () => {
  it("STORY-018 AC-demo: signs out the other sessions, keeps this one, and is idempotent", async () => {
    const mine = await signIn();
    await signIn();
    await signIn();
    const first = await call("POST", "/v1/me/sessions/revoke-others", mine);
    expect(first.res.status).toBe(200);
    expect(first.json.data.revoked_count).toBeGreaterThanOrEqual(2);
    expect((await call("GET", "/v1/me/passkeys", mine)).res.status).toBe(200); // this session survives
    const second = await call("POST", "/v1/me/sessions/revoke-others", mine);
    expect(second.json.data).toEqual({ revoked_count: 0 });
  });

  it("STORY-018 AC-demo-step-up: a stale authentication answers step_up_required with the methods, distinct from unauthenticated", async () => {
    const mine = await signIn();
    for (const sess of state().sessions.values()) sess.strongAt = Date.now() - 60 * 60_000;
    const r = await call("POST", "/v1/me/sessions/revoke-others", mine);
    expect(r.res.status).toBe(401);
    expect(r.json.error.code).toBe("step_up_required");
    expect(r.json.error.details.methods).toEqual(["webauthn", "email_otp"]);
    const anon = await call("POST", "/v1/me/sessions/revoke-others");
    expect(anon.json.error.code).toBe("unauthenticated");
  });
});
