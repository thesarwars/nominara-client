// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NEW-A-1 checkpoint-2: the fifteen endpoints @nominara/client now serves are called THROUGH the
 * typed client (path, parameters, request body), and the wrapper's output is what the served row
 * says, with a field the contract does not carry left absent, never invented.
 */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string>; query?: Record<string, string> }; body?: Record<string, unknown>; headers?: Record<string, string> } };
const calls: Call[] = [];
const replies = new Map<string, unknown>();
function handler(method: string) {
  return vi.fn(async (path: string, init?: Call["init"]) => {
    calls.push({ method, path, init });
    const body = replies.get(`${method} ${path}`);
    if (body === undefined) throw new Error(`unscripted ${method} ${path}`);
    return { data: typeof body === "function" ? (body as () => unknown)() : body, response: new Response(null, { status: 200 }) };
  });
}
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ GET: handler("GET"), POST: handler("POST"), PATCH: handler("PATCH"), PUT: handler("PUT"), DELETE: handler("DELETE") }),
  params: (path: object, query?: object) => ({ params: { path, query } }),
}));

import { getMethodology, exportReport } from "@/lib/api/reports";
import { createApiKey, getWorkspace, listApiKeys, listCreditPacks, listInvoices, purchasePack, revokeApiKey, revokeInvitation } from "@/lib/api/settings";
import { getAccessGrants } from "@/lib/api/session";
import { addComment, completeTask, createTask, getTaskEvents, listTasks, updateTask } from "@/lib/api/tasks";
import { parseCommand } from "@/lib/api/tools";

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-08T00:00:00Z" };
const served = (over: Record<string, unknown> = {}) => ({
  id: "t1", short_ref: "ACM-1", project_id: "p1", goal_id: null, title: "Fix robots", description: "", kind: "technical", origin: "auto", status: "todo", severity: null, source: "aux", rule_code: "AUX-R-001",
  priority: 1, impact_score: 70, effort: "xs", assignee_id: "u1", due_at: "2026-11-01T00:00:00.000Z", dismissed_reason: null, resurface_at: null, completed_at: null, affected_url: null, evidence: null, measured_impact: null, patch: null, playbook_slug: null, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z", ...over,
});
beforeEach(() => {
  calls.length = 0;
  replies.clear();
});
const last = () => calls.at(-1)!;

describe("NEW-A-1 reports: methodology and export go through the typed client", () => {
  const footer = { data_through: null, engines: ["gemini"], engine_data_sources: [{ engine_key: "gemini", data_source: "live" }], timeframe: "30d", sample_size: 0, live_capture_ratio: null, scoring_version: "v1", weight_overrides: null, note: "n" };
  it("NEW-A-1: GET /v1/projects/{id}/reports/methodology, timeframe in the query; a null data_through is kept null", async () => {
    replies.set("GET /v1/projects/{id}/reports/methodology", { data: footer, meta });
    const r = await getMethodology("p1", "30d");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/projects/{id}/reports/methodology", init: { params: { path: { id: "p1" }, query: { timeframe: "30d" } } } });
    expect(r.ok && r.data.data_through).toBeNull();
    expect(r.ok && r.data.engine_data_sources).toEqual([{ engine_key: "gemini", data_source: "live" }]);
  });
  it("NEW-A-1: POST /v1/projects/{id}/reports/export carries the body and an Idempotency-Key", async () => {
    replies.set("POST /v1/projects/{id}/reports/export", { data: { export_id: "e1", format: "pdf", filename: "a.pdf", download_url: "u", footer, pdf: { used: 1, cap: null } }, meta });
    const body = { format: "pdf" as const, sections: ["overview" as const], timeframe: "30d" as const, hide_competitors: false, hide_costs: true };
    await exportReport("p1", body);
    expect(last()).toMatchObject({ method: "POST", path: "/v1/projects/{id}/reports/export", init: { body, params: { path: { id: "p1" } } } });
    expect(last().init!.headers!["Idempotency-Key"]).toMatch(/^report-export-/);
  });
});

describe("NEW-A-1 settings and trust", () => {
  it("NEW-A-1: GET /v1/trust/access-grants", async () => {
    replies.set("GET /v1/trust/access-grants", { data: [{ id: "g1", scope: "metadata", allow_write: false, ticket_ref: "T-1", justification: "j", expires_at: "2026-10-09T00:00:00Z", created_at: "2026-10-08T00:00:00Z" }], pagination: { cursor_next: null, has_more: false, limit: 50 }, meta });
    const r = await getAccessGrants();
    expect(last()).toMatchObject({ method: "GET", path: "/v1/trust/access-grants" });
    expect(r.ok && r.data[0]!.id).toBe("g1");
  });
  it("NEW-A-1: GET /v1/workspaces/{id}", async () => {
    replies.set("GET /v1/workspaces/{id}", { data: { id: "w1", name: "A", slug: "a", org_type: "in_house", region: "us-east-1", timezone: "UTC", plan_key: "free", entitlement_version: 1, status: "active", created_at: "x", updated_at: "x", deletion_scheduled_at: null }, meta });
    await getWorkspace("w1");
    expect(last()).toMatchObject({ method: "GET", path: "/v1/workspaces/{id}", init: { params: { path: { id: "w1" } } } });
  });
  it("NEW-A-1: DELETE /v1/workspaces/{id}/invitations/{invitationId}", async () => {
    replies.set("DELETE /v1/workspaces/{id}/invitations/{invitationId}", { data: null, meta });
    await revokeInvitation("w1", "i1");
    expect(last()).toMatchObject({ method: "DELETE", path: "/v1/workspaces/{id}/invitations/{invitationId}", init: { params: { path: { id: "w1", invitationId: "i1" } } } });
  });
  it("NEW-A-1: API keys list, create (name + permissions, once-only secret) and revoke", async () => {
    const key = { id: "k1", name: "CI", key_prefix: "nk_live_ab", permissions: ["project:read"], project_scope: null, created_by: "u", last_used_at: null, expires_at: null, revoked_at: null, created_at: "x" };
    replies.set("GET /v1/api-keys", { data: [key], meta });
    replies.set("POST /v1/api-keys", { data: { key, secret: "nk_live_secret" }, meta });
    replies.set("DELETE /v1/api-keys/{id}", { data: { ...key, revoked_at: "y" }, meta });
    const l = await listApiKeys();
    expect(l.ok && l.data[0]!.name).toBe("CI");
    const c = await createApiKey({ name: "CI", permissions: ["project:read"] });
    expect(calls.find((x) => x.method === "POST")!.init!.body).toEqual({ name: "CI", permissions: ["project:read"] });
    expect(calls.find((x) => x.method === "POST")!.init!.headers!["Idempotency-Key"]).toMatch(/^api-key-/);
    expect(c.ok && c.data.secret).toBe("nk_live_secret");
    const r = await revokeApiKey("k1");
    expect(last()).toMatchObject({ method: "DELETE", path: "/v1/api-keys/{id}", init: { params: { path: { id: "k1" } } } });
    expect(r.ok && r.data.revoked_at).toBe("y");
  });
  it("NEW-A-1: credit packs list, and purchase returns the hosted Checkout URL (credits are NOT granted by the response)", async () => {
    replies.set("GET /v1/billing/credit-packs", { data: [{ key: "starter_vault", display_name: "Starter vault", credits: 1000, price_usd: "15.00", currency: "usd", min_plan_key: null }], meta });
    replies.set("POST /v1/billing/credit-packs/{key}/purchase", { data: { purchase_id: "pu1", status: "pending", checkout_url: "https://checkout.stripe.test/c/1" }, meta });
    const l = await listCreditPacks();
    expect(l.ok && l.data[0]!.display_name).toBe("Starter vault");
    const p = await purchasePack("starter_vault");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/billing/credit-packs/{key}/purchase", init: { params: { path: { key: "starter_vault" } }, body: {} } });
    expect(last().init!.headers!["Idempotency-Key"]).toMatch(/^pack-/);
    expect(p.ok && p.data).toEqual({ purchase_id: "pu1", status: "pending", checkout_url: "https://checkout.stripe.test/c/1" });
  });
  it("NEW-A-1: POST /v1/command/parse sends {query}", async () => {
    replies.set("POST /v1/command/parse", { data: { parse_id: "x", resolved_by: null, intent: "navigate", confidence: 0.9, slots: {}, candidates: [], suggestions: [], actions: [], cost: { credits: 0 }, cached: true }, meta });
    const r = await parseCommand("open plan");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/command/parse", init: { body: { query: "open plan" } } });
    expect(r.ok && r.data.cached).toBe(true);
  });
});

describe("NEW-A-1 tasks: the typed client, and the served row mapped without inventing what it lacks", () => {
  it("NEW-A-1: listTasks follows the cursor and maps the row (assignee_id, due_at, lower-case effort, null severity stays null)", async () => {
    const pages = [
      { data: [served()], pagination: { cursor_next: "c2", has_more: true, limit: 1 }, meta },
      { data: [served({ id: "t2" })], pagination: { cursor_next: null, has_more: false, limit: 1 }, meta },
    ];
    replies.set("GET /v1/projects/{id}/tasks", () => pages.shift());
    const r = await listTasks("p1");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(calls.filter((c) => c.path === "/v1/projects/{id}/tasks")).toHaveLength(2);
    expect(calls[1]!.init!.params!.query!.cursor).toBe("c2");
    expect(r.data.map((t) => t.task_id)).toEqual(["t1", "t2"]);
    const t = r.data[0]!;
    expect(t.severity).toBeNull();
    expect(t.effort).toBe("XS");
    expect(t.assignee).toBe("u1");
    expect(t.due_date).toBe("2026-11-01");
    // The row served none of these (null = not measured / none): absent, not zero or empty-looking.
    expect(t.measured).toBeNull();
    expect(t.patch).toBeNull();
    expect(t.playbook_slug).toBeNull();
    expect(t.source).toEqual({ type: "aux", label: expect.any(String), href: null });
  });
  it("NEW-A-1: createTask posts {title, kind?, goal_id?} with an Idempotency-Key", async () => {
    replies.set("POST /v1/projects/{id}/tasks", { data: served({ origin: "manual" }), meta });
    const r = await createTask("p1", { title: "Mine", goal_id: "g1" });
    expect(last()).toMatchObject({ method: "POST", path: "/v1/projects/{id}/tasks", init: { body: { title: "Mine", goal_id: "g1" } } });
    expect(last().init!.headers!["Idempotency-Key"]).toMatch(/^task-create-/);
    expect(r.ok && r.data.source.type).toBe("manual");
  });
  it("NEW-A-1: createTask with no goal does not send goal_id: null (the contract wants a string or nothing)", async () => {
    replies.set("POST /v1/projects/{id}/tasks", { data: served(), meta });
    await createTask("p1", { title: "Mine", goal_id: null });
    expect(last().init!.body).toEqual({ title: "Mine" });
  });
  it("NEW-A-1: updateTask maps assignee -> assignee_id and due_date -> due_at", async () => {
    replies.set("PATCH /v1/tasks/{id}", { data: served({ status: "in_progress" }), meta });
    await updateTask("t1", { status: "in_progress", assignee: "u9", due_date: "2026-12-01", dismiss_reason: undefined });
    expect(last()).toMatchObject({ method: "PATCH", path: "/v1/tasks/{id}", init: { params: { path: { id: "t1" } } } });
    expect(last().init!.body).toEqual({ status: "in_progress", assignee_id: "u9", due_at: "2026-12-01" });
  });
  it("NEW-A-1: completeTask returns the task and the verification dates; a null verification stays null", async () => {
    replies.set("POST /v1/tasks/{id}/complete", { data: { task: served({ status: "done" }), milestone: { id: "m", kind: "task_completed", occurred_at: "x" }, verification: null }, meta });
    const r = await completeTask("t1");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/tasks/{id}/complete", init: { params: { path: { id: "t1" } } } });
    expect(last().init!.headers!["Idempotency-Key"]).toMatch(/^task-complete-/);
    expect(r.ok && r.data.task.status).toBe("done");
    expect(r.ok && r.data.verification).toBeNull();
  });
  it("NEW-A-1: getTaskEvents and addComment use the served event (actor object, comment_body)", async () => {
    const ev = { id: "e1", task_id: "t1", event: "commented", actor: { id: "u1", display_name: "Dana", type: "user" }, from_value: null, to_value: null, comment_body: "hello", payload: null, occurred_at: "2026-10-02T00:00:00Z" };
    replies.set("GET /v1/tasks/{id}/events", { data: [ev], pagination: { cursor_next: null, has_more: false, limit: 50 }, meta });
    replies.set("POST /v1/tasks/{id}/comments", { data: ev, meta });
    const r = await getTaskEvents("t1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/tasks/{id}/events" });
    expect(r.ok && r.data[0]).toMatchObject({ event_id: "e1", kind: "comment", actor: "Dana", text: "hello" });
    const c = await addComment("t1", "hello");
    expect(last()).toMatchObject({ method: "POST", path: "/v1/tasks/{id}/comments", init: { body: { body: "hello" } } });
    expect(c.ok && c.data.text).toBe("hello");
  });
  it("NEW-A-1: a system actor with no name is shown as Nominara, not as an empty string", async () => {
    const ev = { id: "e2", task_id: "t1", event: "created", actor: { id: null, display_name: null, type: "system" }, from_value: null, to_value: null, comment_body: null, payload: null, occurred_at: "2026-10-02T00:00:00Z" };
    replies.set("GET /v1/tasks/{id}/events", { data: [ev], pagination: { cursor_next: null, has_more: false, limit: 50 }, meta });
    const r = await getTaskEvents("t1");
    expect(r.ok && r.data[0]!.actor).toBe("Nominara");
  });
});

describe("TRACK-D-FE checkpoint-5: list endpoints follow the cursor envelope", () => {
  const key = (id: string) => ({ id, name: id, key_prefix: "nk_live_ab", permissions: ["project:read"], project_scope: null, created_by: "u", last_used_at: null, expires_at: null, revoked_at: null, created_at: "x" });
  it("NEW-D-1 AC3 FE: listApiKeys reads data[] and follows pagination.cursor_next to the last page", async () => {
    const pages = [
      { data: [key("k1")], pagination: { cursor_next: "c2", has_more: true, limit: 1 }, meta },
      { data: [key("k2")], pagination: { cursor_next: null, has_more: false, limit: 1 }, meta },
    ];
    replies.set("GET /v1/api-keys", () => pages.shift());
    const r = await listApiKeys();
    expect(r.ok && r.data.map((k) => k.id)).toEqual(["k1", "k2"]);
    const gets = calls.filter((c) => c.path === "/v1/api-keys" && c.method === "GET");
    expect(gets).toHaveLength(2);
    expect(gets[1]!.init!.params!.query!.cursor).toBe("c2");
  });
  it("NEW-D-1 AC3 FE: listApiKeys still reads a reply with no pagination member (pre-merge API) as one page", async () => {
    replies.set("GET /v1/api-keys", { data: [key("k1")], meta });
    const r = await listApiKeys();
    expect(r.ok && r.data).toHaveLength(1);
    expect(calls.filter((c) => c.path === "/v1/api-keys" && c.method === "GET")).toHaveLength(1);
  });
  it("STORY-075b FE: listInvoices follows pagination.cursor_next, so an invoice past the first page is not dropped", async () => {
    const inv = (id: string) => ({ id, number: id, status: "paid", subtotal: "1.00", addon_amount: "0.00", credit_pack_amount: "0.00", total: "1.00", currency: "usd", period_start: "x", period_end: "y", hosted_invoice_url: null, pdf_url: null, paid_at: null });
    const pages = [
      { data: [inv("i1")], pagination: { cursor_next: "c2", has_more: true, limit: 1 }, meta },
      { data: [inv("i2")], pagination: { cursor_next: null, has_more: false, limit: 1 }, meta },
    ];
    replies.set("GET /v1/billing/invoices", () => pages.shift());
    const r = await listInvoices();
    expect(r.ok && r.data.map((i) => i.id)).toEqual(["i1", "i2"]);
    const gets = calls.filter((c) => c.path === "/v1/billing/invoices");
    expect(gets).toHaveLength(2);
    expect(gets[1]!.init!.params!.query!.cursor).toBe("c2");
  });
});
