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

describe("STORY-021: demo POST /v1/workspaces/{id}/transfer-ownership", () => {
  it("STORY-021 AC-demo: {recipient_id} offers the transfer for 7 days; non-admin, repeat and the old body are refused", async () => {
    const cookie = await signIn();
    const me = (await call("GET", "/v1/me", cookie)).json.data;
    const wsId = me.active_workspace_id;
    const ws = state().workspaces.get(wsId)!;
    ws.members.push({ userId: "u-test-admin", role: "admin" }, { userId: "u-test-analyst", role: "analyst" });
    const admin = { user_id: "u-test-admin" };
    const analyst = { user_id: "u-test-analyst" };
    const path = `/v1/workspaces/${wsId}/transfer-ownership`;
    expect((await call("POST", path, cookie, { to_user_id: admin?.user_id })).res.status).toBe(400);
    {
      const no = await call("POST", path, cookie, { recipient_id: analyst.user_id });
      expect(no.json.error.details.reason).toBe("recipient_not_admin");
    }
    {
      const r = await call("POST", path, cookie, { recipient_id: admin.user_id });
      expect(r.res.status).toBe(200);
      expect(r.json.data).toMatchObject({ state: "awaiting_acceptance", recipient_id: admin.user_id, resolved_at: null });
      expect(Date.parse(r.json.data.expires_at) - Date.parse(r.json.data.initiated_at)).toBe(7 * 86_400_000);
      expect((await call("POST", path, cookie, { recipient_id: admin.user_id })).json.error.details.reason).toBe("transfer_already_pending");
    }
  });
});
