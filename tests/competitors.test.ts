// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}

describe("Competitors & Displacement (page-inventory §7)", () => {
  it("tracks a detected entity for free, recovery plans create linked tasks once, dismissed losses leave the feed", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const walletBefore = (await call("GET", "/v1/billing/wallet", cookie)).json.data.available;

    const panel = (await call("GET", `/v1/projects/${hub.id}/competitors/panel`, cookie)).json.data;
    const detected = panel.rows.find((r: { tracked: boolean }) => !r.tracked);
    expect(detected.appearances).toBeGreaterThan(0);
    const tracked = await call("POST", `/v1/projects/${hub.id}/competitors`, cookie, { name: detected.label });
    expect(tracked.res.status).toBe(201);
    expect(tracked.json.data.credits_charged).toBe(0);
    expect((await call("GET", "/v1/billing/wallet", cookie)).json.data.available).toBe(walletBefore);

    const gm = (await call("GET", `/v1/projects/${hub.id}/growth-map?timeframe=30d`, cookie)).json.data;
    expect(gm.milestones.some((m: { title: string }) => m.title.includes(detected.label))).toBe(true);

    const feed = (await call("GET", `/v1/projects/${hub.id}/displacements`, cookie)).json.data;
    const d = feed.find((x: { recovered_at: string | null }) => !x.recovered_at);
    expect(d.takers.length).toBeGreaterThan(0);
    const dispBefore = (await call("GET", `/v1/projects/${hub.id}/tasks`, cookie)).json.data.filter((t: { source: string }) => t.source === "displacement").length;
    const plan = await call("POST", `/v1/displacements/${d.id}/recovery-plan`, cookie, {});
    expect(plan.json.data).toHaveLength(d.recovery_task_count);
    expect((await call("POST", `/v1/displacements/${d.id}/recovery-plan`, cookie, {})).res.status).toBe(409);
    const tasks = (await call("GET", `/v1/projects/${hub.id}/tasks`, cookie)).json.data;
    // The served task row names the kind of source only, so the link to one displacement event is the count it adds.
    expect(tasks.filter((t: { source: string }) => t.source === "displacement")).toHaveLength(dispBefore + d.recovery_task_count);

    const dismissed = (await call("POST", `/v1/displacements/${d.id}/dismiss`, cookie, {})).json.data;
    expect(dismissed).toMatchObject({ id: d.id });
    expect(dismissed.dismissed_at).toBeTruthy();
    const after = (await call("GET", `/v1/projects/${hub.id}/displacements`, cookie)).json.data;
    expect(after.some((x: { id: string }) => x.id === d.id)).toBe(false);

    // STORY-092 #15: dismissing is reversible and recorded; the dismissed view lists it with its time, restore returns it.
    const withDismissed = (await call("GET", `/v1/projects/${hub.id}/displacements?include_dismissed=true`, cookie)).json.data;
    expect(withDismissed.find((x: { id: string }) => x.id === d.id).dismissed_at).toBe(dismissed.dismissed_at);
    const restored = await call("POST", `/v1/displacements/${d.id}/restore`, cookie, {});
    expect(restored.res.status).toBe(200);
    expect(restored.json.data).toMatchObject({ id: d.id, dismissed_at: null });
    const back = (await call("GET", `/v1/projects/${hub.id}/displacements`, cookie)).json.data;
    expect(back.find((x: { id: string }) => x.id === d.id).dismissed_at).toBeNull();
    expect((await call("POST", `/v1/displacements/nope/restore`, cookie, {})).res.status).toBe(404);

    const before = await call("GET", `/v1/results/${d.before_result_id}`, cookie);
    expect(before.json.data.metrics.brand_present).toBe(true);
  });
});
