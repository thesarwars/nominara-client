// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}

describe("Outcome attribution (page-inventory §12)", () => {
  it("is optional, flags substitution, keeps Search Console separate and never extrapolates", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const projects = (await call("GET", "/v1/projects", cookie)).json.data as { id: string; slug: string }[];
    const hub = projects.find((p) => p.slug === "hubspot-crm")!;
    const stripe = projects.find((p) => p.slug === "stripe-payments")!;
    expect((await call("GET", `/v1/projects/${stripe.id}/attribution/config`, cookie)).json.data.enabled).toBe(false);
    expect((await call("GET", `/v1/projects/${stripe.id}/attribution`, cookie)).res.status).toBe(409);
    const on = (await call("POST", `/v1/projects/${stripe.id}/attribution/config`, cookie, {})).json.data;
    expect(on.snippet).toContain("<script");
    expect(on.receiving).toBe(false);

    const a = (await call("GET", `/v1/projects/${hub.id}/attribution?timeframe=30d`, cookie)).json.data;
    expect(a.urls.find((u: { pattern: string }) => u.pattern === "ai_substitution_candidate")).toBeTruthy();
    expect(a.totals.ai_sessions).toBe(a.urls.reduce((s: number, u: { ai_sessions: number }) => s + u.ai_sessions, 0));
    expect(a.gsc.surfaces).toEqual(["google_aio", "google_ai_mode"]);
    expect(Object.keys(a.totals)).not.toContain("estimated_total");
  });
});
