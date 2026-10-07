"use server";

import type { ApiResult } from "./contract";
import type { CompetitorPanel, Task } from "./pending";
import { idempotencyKey, pending } from "./transport";

export async function getCompetitorPanel(projectId: string, q: { timeframe: string; engines: string }): Promise<ApiResult<CompetitorPanel>> {
  const qs = new URLSearchParams({ timeframe: q.timeframe, ...(q.engines ? { engines: q.engines } : {}) });
  return pending<CompetitorPanel>("GET", `/projects/${projectId}/competitors/panel?${qs}`);
}

/** Track a detected entity: history is backfilled from stored facts — no capture, 0 credits (FR-CO-02a). */
export async function trackCompetitor(projectId: string, name: string, rootDomain: string | null): Promise<ApiResult<{ entity_id: string; backfilled_days: number; credits_charged: number }>> {
  return pending("POST", `/projects/${projectId}/competitors`, { name, ...(rootDomain ? { root_domain: rootDomain } : {}) }, { "Idempotency-Key": idempotencyKey("competitor-track") });
}

export async function untrackCompetitor(projectId: string, entityId: string): Promise<ApiResult<null>> {
  return pending<null>("DELETE", `/projects/${projectId}/competitors/${entityId}`);
}

/** Generates the tasks the diagnosis implies, pre-linked to the loss (FR-CO-04b). */
export async function createRecoveryPlan(eventId: string): Promise<ApiResult<Task[]>> {
  return pending<Task[]>("POST", `/displacements/${eventId}/recovery-plan`, {}, { "Idempotency-Key": idempotencyKey("recovery-plan") });
}

export async function dismissDisplacement(eventId: string): Promise<ApiResult<null>> {
  return pending<null>("POST", `/displacements/${eventId}/dismiss`, {});
}
