/** DEMO ONLY. Tasks and goals (api-specification §3 Tasks, Analytics → goals). */
import type { Milestone, ServedTask, ServedTaskEvent } from "@/lib/api/contract";
import type { Goal } from "@/lib/api/contract";
import type { Task, TaskEvent } from "@/lib/api/pending";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { scorecards } from "../data";
import { json, jsonPage, problem, projectOf, workspaceOf, type Ctx, type Route } from "../http";
import type { DemoWorkspace } from "../state";
import { uuidFrom } from "../prompts";
import { DAY } from "../random";
import { state } from "../state";
import { goalsOf, tasksOf } from "../tasks";

type WithEvents = { taskEvents?: Map<string, TaskEvent[]>; extraMilestones?: Milestone[] };

function actorOf(ctx: Ctx): string {
  return (ctx.userId && state().users.get(ctx.userId)?.name) || "Someone";
}

/** The timeline; generated tasks start with a "created by rule" event. */
export function eventsOf(p: object, t: Task): TaskEvent[] {
  const store = ((p as WithEvents).taskEvents ??= new Map());
  if (!store.has(t.task_id)) {
    const seed: TaskEvent[] = [{ event_id: `${t.task_id}-0`, kind: "created", actor: t.rule_code === "MANUAL" ? "Alex Rivera" : "Nominara", at: t.created_at, text: t.rule_code === "MANUAL" ? "Created" : `Created by rule ${t.rule_code}` }];
    if (t.assignee) seed.push({ event_id: `${t.task_id}-1`, kind: "assigned", actor: "Alex Rivera", at: t.created_at, text: `Assigned to ${t.assignee}` });
    if (t.completed_at) seed.push({ event_id: `${t.task_id}-2`, kind: "completed", actor: t.assignee ?? "Alex Rivera", at: t.completed_at, text: "Completed — baseline captured, milestone pinned" });
    if (t.measured) seed.push({ event_id: `${t.task_id}-3`, kind: "measured", actor: "Nominara", at: new Date(Date.parse(t.completed_at!) + t.measured.window_days * DAY).toISOString(), text: `Re-measured at +${t.measured.window_days} d: ${t.measured.delta > 0 ? "+" : ""}${t.measured.delta} visibility · ${t.measured.confidence} confidence. ${t.measured.caveat}` });
    if (t.dismissed) seed.push({ event_id: `${t.task_id}-4`, kind: "status", actor: "Alex Rivera", at: t.created_at, text: `Dismissed: ${t.dismissed.reason}` });
    store.set(t.task_id, seed);
  }
  return store.get(t.task_id)!;
}

function log(p: object, t: Task, ctx: Ctx, kind: TaskEvent["kind"], text: string) {
  eventsOf(p, t).push({ event_id: crypto.randomUUID(), kind, actor: actorOf(ctx), at: new Date().toISOString(), text });
}

const STATUS_TEXT: Record<Task["status"], string> = { todo: "Moved to To do", in_progress: "Started", done: "Completed", dismissed: "Dismissed" };

const LIST_PAGE = { cursor_next: null, has_more: false, limit: 100 };

/** The demo keeps a rich internal task; the wire carries only what the contract serves. */
const SERVED_SOURCE: Partial<Record<Task["source"]["type"], ServedTask["source"]>> = { aux_finding: "aux", aux: "aux", source_gap: "source", source: "source", displacement: "displacement" };

function userIdOf(ws: DemoWorkspace | null, name: string | null): string | null {
  if (!name) return null;
  const hit = ws?.members.find((m) => state().users.get(m.userId)?.name === name);
  return hit?.userId ?? name;
}
function nameOf(ws: DemoWorkspace | null, id: string | null): string | null {
  if (!id) return null;
  return state().users.get(id)?.name ?? id;
}

function toServed(t: Task, ws: DemoWorkspace | null): ServedTask {
  const manual = t.source.type === "manual" || t.rule_code === "MANUAL";
  return {
    id: t.task_id,
    short_ref: t.short_ref,
    project_id: t.project_id,
    goal_id: t.goal_id,
    title: t.title,
    description: "",
    kind: t.kind,
    origin: manual ? "manual" : "auto",
    status: t.status,
    severity: t.severity,
    source: SERVED_SOURCE[t.source.type] ?? "content",
    rule_code: manual ? null : t.rule_code,
    priority: 0,
    impact_score: t.impact_score,
    effort: t.effort ? (t.effort.toLowerCase() as NonNullable<ServedTask["effort"]>) : null,
    assignee_id: userIdOf(ws, t.assignee),
    due_at: t.due_date ? `${t.due_date}T00:00:00.000Z` : null,
    dismissed_reason: t.dismissed?.reason ?? null,
    resurface_at: t.dismissed?.resurfaces_at ?? null,
    completed_at: t.completed_at,
    affected_url: null,
    created_at: t.created_at,
    updated_at: t.completed_at ?? t.created_at,
  };
}

const SERVED_EVENT: Record<TaskEvent["kind"], ServedTaskEvent["event"]> = { created: "created", status: "status_changed", assigned: "assigned", goal: "goal_linked", due: "due_changed", comment: "commented", completed: "completed", measured: "evidence_refreshed" };

function eventToServed(e: TaskEvent, taskId: string): ServedTaskEvent {
  const dismissed = e.kind === "status" && e.text.startsWith("Dismissed");
  return {
    id: e.event_id,
    task_id: taskId,
    event: dismissed ? "dismissed" : SERVED_EVENT[e.kind],
    actor: { id: null, display_name: e.actor, type: e.actor === "Nominara" ? "system" : "user" },
    from_value: null,
    to_value: dismissed ? e.text.replace(/^Dismissed:\s*/, "") : null,
    comment_body: e.kind === "comment" ? e.text : null,
    payload: null,
    occurred_at: e.at,
  };
}

function findTask(ws: string | null, id: string) {
  for (const p of state().projects.values()) {
    if (p.workspaceId !== ws) continue;
    const t = tasksOf(p).find((x) => x.task_id === id);
    if (t) return { p, t };
  }
  return null;
}

export const planRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/tasks$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(tasksOf(p).map((t) => toServed(t, workspaceOf(ctx))), 200, {}, LIST_PAGE) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/tasks$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const b = ctx.body as { title?: string; kind?: Task["kind"]; goal_id?: string };
      if (!b.title?.trim()) return problem(400, "validation_failed", "A task needs a title.");
      const list = tasksOf(p);
      const t: Task = {
        task_id: uuidFrom(p.id, "task", b.title, Date.now()),
        project_id: p.id,
        short_ref: `${p.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}-${200 + list.length}`,
        title: b.title.trim(),
        status: "todo",
        severity: "medium",
        kind: b.kind ?? "content",
        impact_score: 50,
        effort: "M",
        rule_code: "MANUAL",
        source: { type: "manual", label: "Added by hand", href: null },
        affects_engines: [],
        assignee: null,
        goal_id: b.goal_id ?? null,
        due_date: null,
        created_at: new Date().toISOString(),
        completed_at: null,
        measured: null,
        dismissed: null,
        patch: null,
        playbook_domain: null,
      };
      list.push(t);
      return json(toServed(t, workspaceOf(ctx)), 201);
    },
  ],
  [
    "PATCH",
    /^\/v1\/tasks\/([^/]+)$/,
    (ctx, m) => {
      const hit = findTask(ctx.workspaceId, m[1]!);
      if (!hit) return problem(404, "not_found", "Task not found.");
      const body = ctx.body as { status?: Task["status"]; assignee_id?: string | null; goal_id?: string | null; due_at?: string | null; dismiss_reason?: string };
      const b = { status: body.status, assignee: body.assignee_id === undefined ? undefined : nameOf(workspaceOf(ctx), body.assignee_id), goal_id: body.goal_id, due_date: body.due_at === undefined ? undefined : body.due_at ? body.due_at.slice(0, 10) : null, dismiss_reason: body.dismiss_reason };
      if (b.status === "dismissed") {
        if (!b.dismiss_reason?.trim()) return problem(400, "validation_failed", "Dismissing needs a reason.", { issues: [{ path: ["dismiss_reason"], message: "Required" }] });
        hit.t.dismissed = { reason: b.dismiss_reason.trim(), resurfaces_at: new Date(Date.now() + 180 * DAY).toISOString() };
      }
      if (b.status === "done") return problem(409, "conflict", "Use complete, which records the baseline and schedules re-measurement.", { current_state: hit.t.status });
      if (b.status && b.status !== hit.t.status) log(hit.p, hit.t, ctx, "status", b.status === "dismissed" ? `Dismissed: ${hit.t.dismissed!.reason}` : STATUS_TEXT[b.status]);
      if (b.status) hit.t.status = b.status;
      if (b.status && b.status !== "dismissed") hit.t.dismissed = null;
      if (b.assignee !== undefined && b.assignee !== hit.t.assignee) {
        hit.t.assignee = b.assignee;
        log(hit.p, hit.t, ctx, "assigned", b.assignee ? `Assigned to ${b.assignee}` : "Unassigned");
      }
      if (b.goal_id !== undefined && b.goal_id !== hit.t.goal_id) {
        hit.t.goal_id = b.goal_id;
        log(hit.p, hit.t, ctx, "goal", b.goal_id ? `Added to goal “${goalsOf(hit.p).find((g) => g.id === b.goal_id)?.title ?? ""}”` : "Removed from its goal");
      }
      if (b.due_date !== undefined && b.due_date !== hit.t.due_date) {
        if (b.due_date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) return problem(400, "validation_failed", "due_date must be YYYY-MM-DD.");
        hit.t.due_date = b.due_date;
        log(hit.p, hit.t, ctx, "due", b.due_date ? `Due ${b.due_date}` : "Due date cleared");
      }
      return json(toServed(hit.t, workspaceOf(ctx)));
    },
  ],
  [
    "POST",
    /^\/v1\/tasks\/([^/]+)\/complete$/,
    (ctx, m) => {
      const hit = findTask(ctx.workspaceId, m[1]!);
      if (!hit) return problem(404, "not_found", "Task not found.");
      if (hit.t.status === "done" || hit.t.status === "dismissed") return problem(409, "conflict", `This task is already ${hit.t.status}.`, { current_state: hit.t.status });
      hit.t.status = "done";
      hit.t.completed_at = new Date().toISOString();
      hit.t.measured = null; // measured at +14 d; until then the UI says it is scheduled
      log(hit.p, hit.t, ctx, "completed", "Completed — baseline captured, milestone pinned");
      ((hit.p as WithEvents).extraMilestones ??= []).push({
        milestone_id: crypto.randomUUID(),
        occurred_at: hit.t.completed_at,
        kind: "task_completed",
        title: hit.t.title,
        detail: `Re-measured at +48 h and +14 d. ${METRIC_COPY.milestone_caveat}`,
        severity: "info",
        source: null,
        affected_engines: hit.t.affects_engines,
        measured_impact: null,
        visible_in_portal: true,
      } as Milestone);
      const done = ((hit.p as WithEvents).extraMilestones ?? []).at(-1)!;
      return json({
        task: toServed(hit.t, workspaceOf(ctx)),
        milestone: { id: done.milestone_id, kind: done.kind, occurred_at: done.occurred_at },
        verification: { at_48h: new Date(Date.now() + 2 * DAY).toISOString(), at_14d: new Date(Date.now() + 14 * DAY).toISOString() },
      });
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/goals$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const tasks = tasksOf(p).filter((t) => t.status !== "dismissed");
      return jsonPage(goalsOf(p).map((g) => ({ ...g, tasks_done: tasks.filter((t) => t.goal_id === g.id && t.status === "done").length, tasks_total: tasks.filter((t) => t.goal_id === g.id).length })), ctx.url);
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/goals$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const b = ctx.body as { title?: string; kind?: string; target?: { metric?: string; target_value?: number; prompt_cluster_id?: string }; target_date?: string };
      // Only the two kinds with a stored, measured baseline are creatable this week (STORY-065 step A).
      if (!b.title?.trim() || (b.kind !== "engine_score" && b.kind !== "topic_authority") || b.target?.metric !== "visibility_score" || typeof b.target.target_value !== "number") return problem(400, "validation_failed", "A goal needs a title, a kind (engine_score or topic_authority) and a Visibility Score target.");
      if (b.target.target_value < 0 || b.target.target_value > 100) return problem(400, "validation_failed", "The target is a Visibility Score from 0 to 100.");
      if (b.kind === "topic_authority" && !b.target.prompt_cluster_id) return problem(400, "validation_failed", "A topic_authority goal needs a prompt_cluster_id.");
      if (b.kind === "engine_score" && b.target.prompt_cluster_id) return problem(400, "validation_failed", "An engine_score goal takes no prompt_cluster_id.");
      const ws = workspaceOf(ctx)!;
      // The baseline is captured here from the measured value, never taken from the caller.
      const now = p.profile ? scorecards(p, ws.plan, { timeframe: "30d", engines: [], topics: b.target.prompt_cluster_id ? [b.target.prompt_cluster_id] : [] }, ws.timezone).blended.visibility_score : null;
      const at = new Date().toISOString();
      const g: Goal = {
        id: uuidFrom(p.id, "goal", b.title, Date.now()),
        project_id: p.id,
        title: b.title.trim(),
        kind: b.kind,
        target: { metric: "visibility_score", target_value: b.target.target_value, ...(b.target.prompt_cluster_id ? { prompt_cluster_id: b.target.prompt_cluster_id } : {}) },
        baseline: now === null ? null : { value: now, cells: null, at },
        current: now === null ? null : { value: now, cells: null, at },
        progress_pct: null,
        sample_state: "insufficient",
        status: "active",
        target_date: b.target_date ?? null,
        achieved_at: null,
        tasks_done: 0,
        tasks_total: 0,
        created_at: at,
      };
      goalsOf(p).push(g);
      return json(g, 201);
    },
  ],
];

planRoutes.push(
  [
    "GET",
    /^\/v1\/tasks\/([^/]+)\/events$/,
    (ctx, m) => {
      const hit = findTask(ctx.workspaceId, m[1]!);
      return hit ? json([...eventsOf(hit.p, hit.t)].reverse().map((e) => eventToServed(e, hit.t.task_id)), 200, {}, LIST_PAGE) : problem(404, "not_found", "Task not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/tasks\/([^/]+)\/comments$/,
    (ctx, m) => {
      const hit = findTask(ctx.workspaceId, m[1]!);
      if (!hit) return problem(404, "not_found", "Task not found.");
      const body = (ctx.body as { body?: string }).body?.trim();
      if (!body || body.length > 4000) return problem(400, "validation_failed", "A comment needs 1–4,000 characters.");
      log(hit.p, hit.t, ctx, "comment", body);
      return json(eventToServed(eventsOf(hit.p, hit.t).at(-1)!, hit.t.task_id), 201);
    },
  ],
);
