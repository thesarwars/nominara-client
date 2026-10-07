"use server";

import type { ApiResult } from "./contract";
import type { Goal, Task, TaskEvent } from "./pending";
import { idempotencyKey, pending } from "./transport";

export async function listTasks(projectId: string): Promise<ApiResult<Task[]>> {
  return pending<Task[]>("GET", `/projects/${projectId}/tasks`);
}

export async function createTask(projectId: string, body: { title: string; source?: Task["source"]; goal_id?: string | null }): Promise<ApiResult<Task>> {
  return pending<Task>("POST", `/projects/${projectId}/tasks`, body, { "Idempotency-Key": idempotencyKey("task-create") });
}

/** Status, assignee, goal. There is no ordering field (FR-AP-UI-01); dismissal needs a reason. */
export async function updateTask(taskId: string, body: { status?: Task["status"]; assignee?: string | null; goal_id?: string | null; due_date?: string | null; dismiss_reason?: string }): Promise<ApiResult<Task>> {
  return pending<Task>("PATCH", `/tasks/${taskId}`, body);
}

/** Captures the baseline, pins a milestone and schedules +48 h / +14 d verification (FR-AP-UI-05). */
export async function completeTask(taskId: string): Promise<ApiResult<Task & { verification: { at_48h: string; at_14d: string; caveat: string } }>> {
  return pending("POST", `/tasks/${taskId}/complete`, {}, { "Idempotency-Key": idempotencyKey("task-complete") });
}

export async function listGoals(projectId: string): Promise<ApiResult<Goal[]>> {
  return pending<Goal[]>("GET", `/projects/${projectId}/goals`);
}

export async function createGoal(projectId: string, body: { title: string; target_date: string; topic_id: string | null; target: number }): Promise<ApiResult<Goal>> {
  return pending<Goal>("POST", `/projects/${projectId}/goals`, body);
}

/** The task timeline, newest first; comments are events too. */
export async function getTaskEvents(taskId: string): Promise<ApiResult<TaskEvent[]>> {
  return pending<TaskEvent[]>("GET", `/tasks/${taskId}/events`);
}

export async function addComment(taskId: string, body: string): Promise<ApiResult<TaskEvent>> {
  return pending<TaskEvent>("POST", `/tasks/${taskId}/comments`, { body });
}
