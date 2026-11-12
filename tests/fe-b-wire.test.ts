// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Checkpoint 3, lane fe-b: the aux, displacement, portal and scheduled-report wrappers call the
 * typed client (the served OpenAPI paths) and no longer go through pending(). The API is observed
 * through a fetch spy, so a request cannot hide behind a mock of the wrapper.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-01T00:00:00Z" };
const seen: { method: string; path: string; query: string; body: unknown; headers: Headers }[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { data: [], meta } };
const queue: { status: number; body: unknown }[] = [];

const fetchSpy = vi.fn(async (req: Request) => {
  const u = new URL(req.url);
  const text = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
  seen.push({ method: req.method, path: u.pathname, query: u.search, body: text ? JSON.parse(text) : undefined, headers: req.headers });
  const r = queue.shift() ?? reply;
  return r.status === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
});

beforeEach(() => {
  seen.length = 0;
  queue.length = 0;
  reply = { status: 200, body: { data: [], meta } };
  fetchSpy.mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.resetModules();
});

const last = () => seen[seen.length - 1]!;

describe("FE-B aux: GET aux-audits, GET aux-findings, PATCH aux-findings/{id}", () => {
  it("FE-B-AUX-1: getLatestAudit asks the project's audits for limit=1 and returns the page's rows", async () => {
    const { getLatestAudit } = await import("@/lib/api/aux");
    reply = { status: 200, body: { data: [{ audit_id: "a1", aux_score: 71, status: "completed" }], pagination: { cursor_next: null, has_more: false, limit: 1 }, meta } };
    const r = await getLatestAudit("p1");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/projects/p1/aux-audits", query: "?limit=1" });
    expect(r.ok && r.data[0]).toMatchObject({ audit_id: "a1", aux_score: 71 });
  });

  it("FE-B-AUX-2: listFindings reads GET /v1/projects/{id}/aux-findings at the page maximum", async () => {
    const { listFindings } = await import("@/lib/api/aux");
    await listFindings("p1");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/projects/p1/aux-findings", query: "?limit=200" });
  });

  it("FE-B-AUX-3: updateFinding PATCHes the wire body: wont_fix carries a reason, acknowledged carries none", async () => {
    const { updateFinding } = await import("@/lib/api/aux");
    await updateFinding("f1", { status: "wont_fix", reason: "legacy page" });
    expect(last()).toMatchObject({ method: "PATCH", path: "/v1/aux-findings/f1", body: { status: "wont_fix", reason: "legacy page" } });
    await updateFinding("f1", { status: "acknowledged" });
    expect(last().body).toEqual({ status: "acknowledged" });
  });

  it("FE-B-AUX-4: an API error is surfaced as the problem, not as an empty list", async () => {
    const { listFindings } = await import("@/lib/api/aux");
    reply = { status: 403, body: { type: "x", title: "forbidden", status: 403, detail: "no", error: { code: "forbidden", message: "No access.", request_id: "r" } } };
    const r = await listFindings("p1");
    expect(r).toMatchObject({ ok: false, status: 403, error: { code: "forbidden" } });
  });

  it("FE-B-AUX-5: finding create-task (served since batch 6) is the typed POST with an Idempotency-Key", async () => {
    const { createFindingTask } = await import("@/lib/api/aux");
    reply = { status: 201, body: { data: { id: "t1", short_ref: "A-1", project_id: "p1", goal_id: null, title: "T", description: "", kind: "technical", origin: "auto", status: "todo", severity: null, source: "aux", rule_code: "AX", priority: 0, impact_score: 1, effort: null, assignee_id: null, due_at: null, dismissed_reason: null, resurface_at: null, completed_at: null, affected_url: null, seeding: false, review: null, evidence: null, measured_impact: null, patch: null, playbook_slug: null, created_at: "x", updated_at: "x" }, meta } };
    expect(await createFindingTask("f1")).toMatchObject({ ok: true, data: { task_id: "t1" } });
    expect(last()).toMatchObject({ method: "POST", path: "/v1/aux-findings/f1/create-task" });
    expect(last().headers.get("idempotency-key")).toMatch(/^finding-task-/);
  });

  it("FE-B-AUX-6: the manual re-audit is the typed POST, echoes the previewed figure, and previews without charging (decision 39)", async () => {
    const { previewAudit, startAudit } = await import("@/lib/api/aux");
    reply = { status: 200, body: { data: { credits: 12, requested_scope: "key_pages", pricing: { pages_priced: 12, base_credits: 10, base_page_band: 25, extra_page_credits: 2 }, credits_charged: 0 }, meta } };
    expect(await previewAudit("p1")).toMatchObject({ ok: true, data: { credits: 12, credits_charged: 0 } });
    expect(last()).toMatchObject({ method: "POST", path: "/v1/projects/p1/aux-audits/preview" });
    expect(last().headers.get("x-nominara-confirmed-credits")).toBeNull();
    reply = { status: 202, body: { data: { audit_id: "a2", status: "queued", trigger: "manual", requested_scope: "key_pages", credits_charged: 12, credits_refunded: 0, pricing: { pages_priced: 12, base_credits: 10, base_page_band: 25, extra_page_credits: 2 } }, meta } };
    expect(await startAudit("p1", 12)).toMatchObject({ ok: true, data: { status: "queued", credits_charged: 12 } });
    expect(last()).toMatchObject({ method: "POST", path: "/v1/projects/p1/aux-audits" });
    expect(last().headers.get("x-nominara-confirmed-credits")).toBe("12");
    expect(last().headers.get("idempotency-key")).toBeTruthy();
  });
});

describe("FE-B competitors: POST displacements/{id}/dismiss", () => {
  it("FE-B-COMP-1: dismissDisplacement POSTs the typed route and returns the dismissal row", async () => {
    const { dismissDisplacement } = await import("@/lib/api/competitors");
    reply = { status: 200, body: { data: { id: "d1", dismissed_at: "2026-10-01T00:00:00Z" }, meta } };
    const r = await dismissDisplacement("d1");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/displacements/d1/dismiss" });
    expect(r.ok && r.data).toEqual({ id: "d1", dismissed_at: "2026-10-01T00:00:00Z" });
  });

  it("FE-B-COMP-2 (checkpoint-4): createRecoveryPlan POSTs the typed route with an Idempotency-Key and returns the created tasks", async () => {
    const { createRecoveryPlan } = await import("@/lib/api/competitors");
    reply = { status: 201, body: { data: [{ id: "t1", title: "Fix" }], meta } };
    const r = await createRecoveryPlan("d1");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/displacements/d1/recovery-plan" });
    expect(last().headers.get("idempotency-key")).toMatch(/^recovery-plan-/);
    expect(r.ok && r.data).toHaveLength(1);
  });
});

describe("checkpoint-4: portal overview, audit log and credit packs on the typed client", () => {
  it("NEW-E-FE (checkpoint-4): getPortalOverview is the typed GET /v1/portal/overview with the timeframe", async () => {
    const { getPortalOverview } = await import("@/lib/api/portal");
    await getPortalOverview("7d");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/portal/overview", query: "?timeframe=7d" });
    await getPortalOverview();
    expect(last()).toMatchObject({ method: "GET", path: "/v1/portal/overview", query: "" });
  });

  it("NEW-D-3 FE (checkpoint-4): getAuditLog is the typed GET /v1/audit-log with category, actor_id, cursor and limit, and returns the page cursor", async () => {
    const { getAuditLog } = await import("@/lib/api/settings");
    reply = { status: 200, body: { data: [], pagination: { cursor_next: "c2", has_more: true, limit: 50 }, meta } };
    const r = await getAuditLog({ category: "security", actor_id: "u1", cursor: "c1", limit: 50 });
    expect(last()).toMatchObject({ method: "GET", path: "/v1/audit-log" });
    expect(Object.fromEntries(new URLSearchParams(last().query))).toEqual({ category: "security", actor_id: "u1", cursor: "c1", limit: "50" });
    expect(r.ok && r.pagination).toEqual({ cursor_next: "c2", has_more: true, limit: 50 });
  });

  it("NEW-D-1 FE (checkpoint-4): listCreditPacks follows the cursor envelope to the last page, so no pack is silently dropped", async () => {
    const { listCreditPacks } = await import("@/lib/api/settings");
    const pack = (key: string) => ({ key, display_name: key, credits: 1, price_usd: "1.00", currency: "USD", min_plan_key: null });
    queue.push({ status: 200, body: { data: [pack("a")], pagination: { cursor_next: "c2", has_more: true, limit: 1 }, meta } }, { status: 200, body: { data: [pack("b")], pagination: { cursor_next: null, has_more: false, limit: 1 }, meta } });
    const r = await listCreditPacks();
    expect(seen.map((x) => `${x.method} ${x.path}${x.query}`)).toEqual(["GET /v1/billing/credit-packs", "GET /v1/billing/credit-packs?cursor=c2"]);
    expect(r.ok && r.data.map((p) => p.key)).toEqual(["a", "b"]);
  });
});

describe("FE-B prompts: GET displacements", () => {
  it("FE-B-PROMPTS-1: getDisplacements reads GET /v1/projects/{id}/displacements (no availability gate in api mode)", async () => {
    const { getDisplacements } = await import("@/lib/api/prompts");
    await getDisplacements("p1");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/projects/p1/displacements" });
  });
});

describe("FE-B portal: GET growth-map, tasks, matrix", () => {
  it("FE-B-PORTAL-1: the three portal reads use ?project and ?timeframe on the typed routes and send nothing but GET", async () => {
    const { getPortalGrowthMap, getPortalTasks, getPortalMatrix } = await import("@/lib/api/portal");
    await getPortalGrowthMap("p1", "30d");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/portal/growth-map", query: "?project=p1&timeframe=30d" });
    await getPortalTasks("p1");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/portal/tasks", query: "?project=p1" });
    await getPortalMatrix("p1", "7d");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/portal/matrix", query: "?project=p1&timeframe=7d" });
    expect(seen.every((s) => s.method === "GET")).toBe(true);
  });

  it("FE-B-PORTAL-2: a null engine score stays null (absence is not zero)", async () => {
    const { getPortalMatrix } = await import("@/lib/api/portal");
    reply = { status: 200, body: { data: { engines: [{ engine_key: "gemini", data_source: "live", visibility_score: null, presence_rate: null, share_of_voice: null }] }, meta } };
    const r = await getPortalMatrix("p1", "30d");
    expect(r.ok && r.data.engines[0]).toMatchObject({ visibility_score: null, presence_rate: null, share_of_voice: null });
  });
});

describe("FE-B reports: scheduled-reports GET/POST/PATCH/DELETE and send-now", () => {
  const body = { label: "Monthly", project_ids: ["p1"], sections: ["overview" as const], cadence: "monthly" as const, day: 1, hour: 9, format: "pdf" as const, recipients: ["a@b.co"], timeframe: "30d" as const };

  it("FE-B-REPORTS-1: list, create, pause, delete and send-now each hit their typed route and method", async () => {
    const m = await import("@/lib/api/reports");
    await m.listSchedules();
    expect(last()).toMatchObject({ method: "GET", path: "/v1/scheduled-reports" });
    await m.createSchedule(body);
    expect(last()).toMatchObject({ method: "POST", path: "/v1/scheduled-reports", body });
    await m.setSchedulePaused("s1", true);
    expect(last()).toMatchObject({ method: "PATCH", path: "/v1/scheduled-reports/s1", body: { paused: true } });
    reply = { status: 204, body: null };
    await m.deleteSchedule("s1");
    expect(last()).toMatchObject({ method: "DELETE", path: "/v1/scheduled-reports/s1" });
    reply = { status: 200, body: { data: { delivery_id: "d", at: "2026-10-01T00:00:00Z", status: "logged", reason: null, recipients: 1 }, meta } };
    const sent = await m.sendScheduleNow("s1");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/scheduled-reports/s1/send-now" });
    expect(sent.ok && sent.data).toMatchObject({ delivery_id: "d", status: "logged" });
  });
});
