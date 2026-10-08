"use server";

import type { ApiResult, DisplacementDismissal, TrackedCompetitor } from "./contract";
import type { Task } from "./pending";
import type { CompetitorPanel } from "./contract";
import { routeServed } from "./availability";
import { client, idempotencyKey, notAvailableYet, params, pending, settle } from "./transport";

export async function getCompetitorPanel(projectId: string, q: { timeframe: string; engines: string }): Promise<ApiResult<CompetitorPanel>> {
  return settle((await client()).GET("/v1/projects/{id}/competitors/panel", params({ id: projectId }, { timeframe: q.timeframe, engines: q.engines })));
}

/** Track a detected entity: history is backfilled from stored facts — no capture, 0 credits (FR-CO-02a). */
export async function trackCompetitor(projectId: string, name: string, rootDomain: string | null): Promise<ApiResult<TrackedCompetitor>> {
  return settle((await client()).POST("/v1/projects/{id}/competitors", { ...params({ id: projectId }), body: { name, ...(rootDomain ? { root_domain: rootDomain } : {}) }, headers: { "Idempotency-Key": idempotencyKey("competitor-track") } }));
}

export async function untrackCompetitor(projectId: string, entityId: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/projects/{id}/competitors/{competitorId}", params({ id: projectId, competitorId: entityId })));
}

/** Generates the tasks the diagnosis implies, pre-linked to the loss (FR-CO-04b). */
export async function createRecoveryPlan(eventId: string): Promise<ApiResult<Task[]>> {
  return routeServed.recoveryPlan ? pending<Task[]>("POST", `/displacements/${eventId}/recovery-plan`, {}, { "Idempotency-Key": idempotencyKey("recovery-plan") }) : notAvailableYet("The recovery plan");
}

export async function dismissDisplacement(eventId: string): Promise<ApiResult<DisplacementDismissal>> {
  return settle((await client()).POST("/v1/displacements/{id}/dismiss", params({ id: eventId })));
}
