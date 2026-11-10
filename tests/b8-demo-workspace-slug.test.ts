// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";

/** The demo backend mirrors POST /workspaces as the API now serves it (STORY-195 AC2, decision 96c): the slug is accepted, refused when taken or reserved. */
async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}
async function signUp(email: string) {
  const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email, code: "12345678" });
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

describe("STORY-195 AC2: the demo's POST /workspaces", () => {
  it("accepts the slug it is given and returns it", async () => {
    const cookie = await signUp(`slug.a.${Date.now()}@acme.test`);
    const r = await call("POST", "/v1/workspaces", cookie, { name: "Acme Co", slug: "acme-eu-team" });
    expect(r.res.status).toBe(201);
    expect(r.json.data.slug).toBe("acme-eu-team");
  });

  it("refuses a reserved slug with 409 conflict / slug_reserved, and a taken one with slug_taken; nothing is created", async () => {
    const a = await signUp(`slug.b.${Date.now()}@acme.test`);
    const reserved = await call("POST", "/v1/workspaces", a, { name: "Admin", slug: "admin" });
    expect(reserved.res.status).toBe(409);
    expect(reserved.json.error).toMatchObject({ code: "conflict", details: { reason: "slug_reserved" } });
    expect((await call("POST", "/v1/workspaces", a, { name: "Mine", slug: "taken-slug" })).res.status).toBe(201);
    const b = await signUp(`slug.c.${Date.now()}@acme.test`);
    const taken = await call("POST", "/v1/workspaces", b, { name: "Other", slug: "taken-slug" });
    expect(taken.res.status).toBe(409);
    expect(taken.json.error.details).toMatchObject({ reason: "slug_taken" });
    // Still free to try again: the refusal created no workspace for b.
    expect((await call("POST", "/v1/workspaces", b, { name: "Other", slug: "other-slug" })).res.status).toBe(201);
  });

  it("derives a slug from the name when none is sent, skipping a reserved word", async () => {
    const cookie = await signUp(`slug.d.${Date.now()}@acme.test`);
    const r = await call("POST", "/v1/workspaces", cookie, { name: "Support" });
    expect(r.res.status).toBe(201);
    expect(r.json.data.slug).not.toBe("support");
    expect(r.json.data.slug).toMatch(/^support-/);
  });
});
