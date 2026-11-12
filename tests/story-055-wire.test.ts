// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-055 (owner decision 30), client half: completing a seeding task sends `{ url }`, a task can be `in_review`,
 * `task.review` reaches the UI model, and every refusal has its own plain-language copy.
 */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string> }; body?: Record<string, unknown>; headers?: Record<string, string> } };
const calls: Call[] = [];
const replies = new Map<string, unknown>();
function handler(method: string) {
  return vi.fn(async (path: string, init?: Call["init"]) => {
    calls.push({ method, path, init });
    const body = replies.get(`${method} ${path}`);
    if (body === undefined) throw new Error(`unscripted ${method} ${path}`);
    return { data: body, response: new Response(null, { status: 200 }) };
  });
}
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ GET: handler("GET"), POST: handler("POST"), PATCH: handler("PATCH") }),
  params: (path: object, query?: object) => ({ params: { path, query } }),
}));

import { completeTask } from "@/lib/api/tasks";
import { eventFromServed, taskFromServed } from "@/lib/api/task-model";
import { ApiError } from "@/lib/api/errors";
import { checkPostUrl, completeErrorCopy } from "@/lib/api/task-review";
import { REVIEW_FAILURE_COPY } from "@/lib/copy/task-review";
import type { ServedTask, ServedTaskEvent } from "@/lib/api/contract";
import type { Problem } from "@/lib/api/contract";

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-08T00:00:00Z" };
const served = (over: Partial<ServedTask> = {}): ServedTask => ({
  id: "t1", short_ref: "ACM-1", project_id: "p1", goal_id: null, title: "Get cited on reddit.com", description: "", kind: "authority", origin: "auto", status: "todo", severity: null, source: "source", rule_code: null,
  priority: 1, impact_score: 70, effort: "xs", assignee_id: null, due_at: null, dismissed_reason: null, resurface_at: null, completed_at: null, affected_url: null, seeding: false, review: null, evidence: null, measured_impact: null, patch: null, playbook_slug: null, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z", ...over,
});
const review = { state: "pending", url: "https://reddit.com/r/x/1", submitted_at: "2026-10-30T00:00:00Z", reason: null } as const;
beforeEach(() => {
  calls.length = 0;
  replies.clear();
});

describe("STORY-055 client: the complete call", () => {
  it("STORY-055-C1: completeTask(id, url) sends the strict body { url }; without a url it sends no body at all", async () => {
    replies.set("POST /v1/tasks/{id}/complete", { data: { task: served({ status: "in_review", review }), milestone: null, verification: null }, meta });
    await completeTask("t1", "https://reddit.com/r/x/1");
    expect(calls.at(-1)!.init!.body).toEqual({ url: "https://reddit.com/r/x/1" });
    await completeTask("t1");
    expect(calls.at(-1)!.init!.body).toBeUndefined();
    expect(calls.at(-1)!.init!.headers!["Idempotency-Key"]).toMatch(/^task-complete-/);
  });
  it("STORY-055-C2: an in_review response (null milestone, null verification) maps to an in_review task carrying its review", async () => {
    replies.set("POST /v1/tasks/{id}/complete", { data: { task: served({ status: "in_review", review }), milestone: null, verification: null }, meta });
    const r = await completeTask("t1", "https://reddit.com/r/x/1");
    expect(r.ok && r.data.task.status).toBe("in_review");
    expect(r.ok && r.data.task.review).toEqual(review);
    expect(r.ok && r.data.verification).toBeNull();
  });
  it("STORY-055-C3: a task with no review has review null; an unverified one keeps its reason", () => {
    expect(taskFromServed(served()).review).toBeNull();
    const t = taskFromServed(served({ status: "in_review", review: { ...review, state: "unverified", reason: "no_mention" } }));
    expect(t.review).toMatchObject({ state: "unverified", reason: "no_mention" });
  });
  it("STORY-055-C4: Task['status'] is derived from the generated client, so in_review cannot be forgotten again", () => {
    const src = readFileSync(join(process.cwd(), "lib/api/pending.ts"), "utf8");
    expect(src).toMatch(/export type TaskStatus = ServedTask\["status"\];/);
  });
});

describe("STORY-055 client: the timeline", () => {
  const ev = (event: ServedTaskEvent["event"], payload: ServedTaskEvent["payload"] = null): ServedTaskEvent => ({ id: "e1", task_id: "t1", event, actor: { id: null, display_name: null, type: "system" }, from_value: null, to_value: null, comment_body: null, payload, occurred_at: "2026-10-30T00:00:00Z" });
  it("STORY-055-E1: verification_submitted and verification_failed have their own kinds and plain text", () => {
    const sub = eventFromServed(ev("verification_submitted", { url: "https://reddit.com/r/x/1" }));
    expect(sub.kind).toBe("verification_submitted");
    expect(sub.text).toMatch(/submitted .*for verification/i);
    const failed = eventFromServed(ev("verification_failed", { reason: "no_mention" }));
    expect(failed.kind).toBe("verification_failed");
    expect(failed.text).toContain(REVIEW_FAILURE_COPY.no_mention);
  });
  it("STORY-055-E2: a failure with a reason the client does not know is still shown, never dropped or invented", () => {
    expect(eventFromServed(ev("verification_failed", { reason: "novel" })).text).toMatch(/verification/i);
    expect(eventFromServed(ev("verification_failed")).text).toMatch(/verification/i);
  });
});

describe("STORY-055 client: the URL pre-check", () => {
  it("STORY-055-V1: accepts an http(s) address and returns it trimmed", () => {
    expect(checkPostUrl("  https://www.reddit.com/r/x/comments/1  ")).toEqual({ ok: true, url: "https://www.reddit.com/r/x/comments/1" });
    expect(checkPostUrl("http://example.com/a")).toMatchObject({ ok: true });
  });
  it.each([
    ["", "empty"],
    ["reddit.com/r/x", "no scheme"],
    ["not a url", "not a url"],
    ["ftp://example.com/a", "non-http scheme"],
    ["javascript:alert(1)", "script scheme"],
    ["https://user:pw@example.com/a", "credentials"],
    [`https://example.com/${"a".repeat(2100)}`, "over 2048 characters"],
  ])("STORY-055-V2: refuses %s (%s) before any request", (raw) => {
    expect(checkPostUrl(raw).ok).toBe(false);
  });
  it("STORY-055-V3: the credentials message never echoes what was typed", () => {
    const r = checkPostUrl("https://user:secret@example.com/a");
    expect(r.ok === false && r.message).not.toContain("secret");
  });
});

describe("STORY-055 client: errors in plain language", () => {
  const err = (status: number, code: Problem["code"], message: string, details?: Record<string, unknown>) => new ApiError(status, { code, message, details, request_id: "r" });
  it("STORY-055-X1: 422 unsafe_target", () => {
    expect(completeErrorCopy(err(422, "unsafe_target", "x"))).toMatch(/public web page|public/i);
  });
  it("STORY-055-X2: 409 while a check is pending says it is still being checked, was queued again and may answer unreachable", () => {
    const m = completeErrorCopy(err(409, "conflict", "the submitted URL is still being verified", { current_state: "in_review" }));
    expect(m).toMatch(/still being checked/i);
    expect(m).toMatch(/queued again/i);
    expect(m).toMatch(/blocks automated checks/i);
  });
  it("STORY-055-X3: 409 no_source_domain", () => {
    expect(completeErrorCopy(err(409, "conflict", "x", { reason: "no_source_domain", current_state: "todo" }))).toMatch(/no site to check|source site/i);
  });
  it("STORY-055-X4: 400 validation_failed asks for a full web address", () => {
    expect(completeErrorCopy(err(400, "validation_failed", "url: must not contain a user name or password"))).toMatch(/web address/i);
  });
  it("STORY-055-X5: any other error keeps the server's own message", () => {
    expect(completeErrorCopy(err(409, "conflict", "a done task cannot be completed", { current_state: "done" }))).toBe("a done task cannot be completed");
    expect(completeErrorCopy(new Error("boom"))).toBe("boom");
  });
  it("STORY-055-X6: the served seeding flag reaches the UI model (it, not a 400 or a kind, decides the completion form)", () => {
    expect(taskFromServed(served({ seeding: true })).seeding).toBe(true);
    expect(taskFromServed(served({ kind: "authority", seeding: false })).seeding).toBe(false);
  });
  it("STORY-055-X7: every failure reason in the contract has plain copy", () => {
    for (const k of ["no_mention", "unreachable", "not_a_page", "unsafe_target", "wrong_domain", "no_brand_names", "url_echoes_brand"] as const) expect(REVIEW_FAILURE_COPY[k].length).toBeGreaterThan(10);
  });
  it("STORY-055-X8: url_echoes_brand says the link looks like a search or listing page repeating the brand, and asks for the page with the mention", () => {
    expect(REVIEW_FAILURE_COPY.url_echoes_brand).toMatch(/search or listing page/i);
    expect(REVIEW_FAILURE_COPY.url_echoes_brand).toMatch(/where the mention actually appears/i);
  });
  it("STORY-055-X9: unreachable keeps owner decision 51: not checkable automatically, sites may block it, the task stays open", () => {
    expect(REVIEW_FAILURE_COPY.unreachable).toMatch(/couldn.t check this site automatically/i);
    expect(REVIEW_FAILURE_COPY.unreachable).toMatch(/block automated checks/i);
    expect(REVIEW_FAILURE_COPY.unreachable).toMatch(/task stays open/i);
  });
});
