"use server";

import type { ApiResult, CreateGoalBody, CreateTaskBody, Goal, ServedTask, ServedTaskEvent, TaskCompletion, UpdateTaskBody } from "./contract";
import type { Task, TaskEvent } from "./pending";
import { readAllPages } from "./paging";
import { eventFromServed, taskFromServed } from "./task-model";
import { client, idempotencyKey, params, settle } from "./transport";

const PAGE = 100;
const MAX_PAGES = 20;

export async function listTasks(projectId: string): Promise<ApiResult<Task[]>> {
  const rows: ServedTask[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const r = await settle<ServedTask[]>((await client()).GET("/v1/projects/{id}/tasks", params({ id: projectId }, { limit: String(PAGE), cursor })));
    if (!r.ok) return r;
    rows.push(...r.data);
    if (!r.pagination?.has_more || !r.pagination.cursor_next) return { ...r, data: rows.map(taskFromServed) };
    cursor = r.pagination.cursor_next;
  }
  return { ok: true, data: rows.map(taskFromServed), wallet: null };
}

export async function createTask(projectId: string, body: { title: string; kind?: CreateTaskBody["kind"]; goal_id?: string | null }): Promise<ApiResult<Task>> {
  const wire: CreateTaskBody = { title: body.title, ...(body.kind ? { kind: body.kind } : {}), ...(body.goal_id ? { goal_id: body.goal_id } : {}) };
  const r = await settle<ServedTask>((await client()).POST("/v1/projects/{id}/tasks", { ...params({ id: projectId }), body: wire, headers: { "Idempotency-Key": idempotencyKey("task-create") } }));
  return r.ok ? { ...r, data: taskFromServed(r.data) } : r;
}

/** Status, assignee, goal. There is no ordering field (FR-AP-UI-01); dismissal needs a reason. */
export async function updateTask(taskId: string, body: { status?: UpdateTaskBody["status"]; assignee?: string | null; goal_id?: string | null; due_date?: string | null; dismiss_reason?: string }): Promise<ApiResult<Task>> {
  const wire: UpdateTaskBody = {
    ...(body.status !== undefined ? { status: body.status } : {}),
    ...(body.assignee !== undefined ? { assignee_id: body.assignee } : {}),
    ...(body.goal_id !== undefined ? { goal_id: body.goal_id } : {}),
    ...(body.due_date !== undefined ? { due_at: body.due_date } : {}),
    ...(body.dismiss_reason !== undefined ? { dismiss_reason: body.dismiss_reason } : {}),
  };
  const r = await settle<ServedTask>((await client()).PATCH("/v1/tasks/{id}", { ...params({ id: taskId }), body: wire }));
  return r.ok ? { ...r, data: taskFromServed(r.data) } : r;
}

/**
 * Captures the baseline, pins a milestone and, when the API schedules it, +48 h / +14 d verification (FR-AP-UI-05). `verification` is null when none is scheduled.
 * A seeding task (playbook or source domain) is completed WITH the URL of the contribution (STORY-055): the task goes `in_review`, nothing is
 * pinned yet (the milestone is null), and a job verifies the page. Without a `url` no body is sent, exactly as for any other task.
 */
export async function completeTask(taskId: string, url?: string): Promise<ApiResult<{ task: Task; verification: TaskCompletion["verification"] }>> {
  const r = await settle<TaskCompletion>((await client()).POST("/v1/tasks/{id}/complete", { ...params({ id: taskId }), ...(url !== undefined ? { body: { url } } : {}), headers: { "Idempotency-Key": idempotencyKey("task-complete") } }));
  return r.ok ? { ...r, data: { task: taskFromServed(r.data.task), verification: r.data.verification } } : r;
}

export async function listGoals(projectId: string): Promise<ApiResult<Goal[]>> {
  return readAllPages<Goal>((cursor) => settle<Goal[]>(client().then((c) => c.GET("/v1/projects/{id}/goals", params({ id: projectId }, { cursor })))), "The goal list did not end.");
}

/**
 * Only `engine_score` and `topic_authority` are creatable (the other kinds have no stored baseline).
 * A topic_authority goal names its prompt cluster; an engine_score goal must not. The baseline is
 * captured by the server, never sent.
 */
export async function createGoal(
  projectId: string,
  g: { title: string; kind: CreateGoalBody["kind"]; target_value: number; prompt_cluster_id?: string; target_date?: string },
): Promise<ApiResult<Goal>> {
  const body: CreateGoalBody = {
    title: g.title,
    kind: g.kind,
    target: { metric: "visibility_score", target_value: g.target_value, ...(g.prompt_cluster_id ? { prompt_cluster_id: g.prompt_cluster_id } : {}) },
    ...(g.target_date ? { target_date: g.target_date } : {}),
  };
  return settle((await client()).POST("/v1/projects/{id}/goals", { ...params({ id: projectId }), body }));
}

/** The task timeline, newest first; comments are events too. */
export async function getTaskEvents(taskId: string): Promise<ApiResult<TaskEvent[]>> {
  const rows: ServedTaskEvent[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const r = await settle<ServedTaskEvent[]>((await client()).GET("/v1/tasks/{id}/events", params({ id: taskId }, { limit: String(PAGE), cursor })));
    if (!r.ok) return r;
    rows.push(...r.data);
    if (!r.pagination?.has_more || !r.pagination.cursor_next) return { ...r, data: rows.map(eventFromServed) };
    cursor = r.pagination.cursor_next;
  }
  return { ok: true, data: rows.map(eventFromServed), wallet: null };
}

export async function addComment(taskId: string, body: string): Promise<ApiResult<TaskEvent>> {
  const r = await settle<ServedTaskEvent>((await client()).POST("/v1/tasks/{id}/comments", { ...params({ id: taskId }), body: { body } }));
  return r.ok ? { ...r, data: eventFromServed(r.data) } : r;
}
