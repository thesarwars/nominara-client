// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}

describe("Action Plan (page-inventory §11)", () => {
  it("keeps four statuses, demands a dismissal reason, completes through the milestone path and logs a timeline", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const tasks = (await call("GET", `/v1/projects/${hub.id}/tasks`, cookie)).json.data as { id: string; title: string; status: string; origin: string; source: string; rule_code: string | null }[];
    expect(new Set(tasks.map((t) => t.status))).toEqual(new Set(["todo", "in_progress", "done", "dismissed"]));
    for (const t of tasks.filter((x) => x.origin === "auto")) expect(["aux", "source", "displacement", "content"]).toContain(t.source);
    for (const t of tasks) expect(Object.keys(t)).not.toContain("lane_order");

    const t = tasks.find((x) => x.status === "todo")!;
    expect((await call("PATCH", `/v1/tasks/${t.id}`, cookie, { status: "dismissed" })).res.status).toBe(400);
    expect((await call("PATCH", `/v1/tasks/${t.id}`, cookie, { status: "done" })).res.status).toBe(409);
    const members = (await call("GET", `/v1/workspaces/${DEMO_WORKSPACE_ID}/members`, cookie)).json.data;
    await call("PATCH", `/v1/tasks/${t.id}`, cookie, { assignee_id: members[1].user_id, due_at: "2026-12-01" });
    await call("POST", `/v1/tasks/${t.id}/comments`, cookie, { body: "Starting Monday" });
    const done = (await call("POST", `/v1/tasks/${t.id}/complete`, cookie, {})).json.data;
    expect(Object.keys(done.verification).sort()).toEqual(["at_14d", "at_48h"]);
    expect(done.task.status).toBe("done");
    expect((await call("POST", `/v1/tasks/${t.id}/complete`, cookie, {})).res.status).toBe(409);
    const events = (await call("GET", `/v1/tasks/${t.id}/events`, cookie)).json.data.map((e: { event: string }) => e.event);
    expect(events).toEqual(expect.arrayContaining(["created", "assigned", "due_changed", "commented", "completed"]));
    const gm = (await call("GET", `/v1/projects/${hub.id}/growth-map?timeframe=30d`, cookie)).json.data;
    expect(gm.milestones.some((m: { kind: string; title: string }) => m.kind === "task_completed")).toBe(true);
    expect(gm.milestones.find((m: { kind: string; title: string; detail: string | null }) => m.kind === "task_completed" && m.title === t.title)?.detail).toMatch(/Observational/);

    const goals = (await call("GET", `/v1/projects/${hub.id}/goals`, cookie)).json.data;
    const g = goals[0];
    expect(g.tasks_total).toBeGreaterThan(0);
  });
});
