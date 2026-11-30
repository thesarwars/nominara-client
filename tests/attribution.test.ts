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
    const stripe = projects.find((p) => p.slug === "zendesk-service-hub")!;
    expect((await call("GET", `/v1/projects/${stripe.id}/attribution/config`, cookie)).json.data.config).toBeNull();
    const empty = (await call("GET", `/v1/projects/${stripe.id}/attribution`, cookie)).json.data;
    expect(empty.rows).toEqual([]);
    expect(empty.computed_at).toBeNull();
    expect((await call("POST", `/v1/projects/${stripe.id}/attribution/config`, cookie, {})).res.status).toBe(422);
    const on = (await call("POST", `/v1/projects/${stripe.id}/attribution/config`, cookie, { method: "script", allowed_origins: ["https://stripe.example"] })).json.data;
    expect(on.snippet).toContain("<script");
    expect(on.receiving).toBe(false);
    expect(on.status).toBe("pending");
    expect((await call("POST", `/v1/projects/${stripe.id}/attribution/config`, cookie, { method: "script", allowed_origins: ["https://stripe.example"] })).res.status).toBe(409);

    const a = (await call("GET", `/v1/projects/${hub.id}/attribution?timeframe=30d`, cookie)).json.data;
    expect(a.rows.find((u: { pattern: string }) => u.pattern === "ai_substitution_candidate").flagged).toBe(true);
    expect(a.rows.some((u: { pattern: string }) => u.pattern === "insufficient_data")).toBe(true);
    expect(a.gsc_connected).toBe(true);
    expect(a.substitution_candidates).toBe(1);
    expect(Object.keys(a)).not.toContain("estimated_total");
  });
});
