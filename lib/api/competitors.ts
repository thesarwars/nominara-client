"use server";

import type { ApiResult, Displacement, DisplacementDismissal, RecoveryPlan, TrackedCompetitor } from "./contract";
import type { CompetitorPanel } from "./contract";
import { client, idempotencyKey, params, settle } from "./transport";

export async function getCompetitorPanel(projectId: string, q: { timeframe: string; engines: string; topics?: string }): Promise<ApiResult<CompetitorPanel>> {
  // STORY-090 AC8: comma-separated topic-cluster ids, omitted when none are chosen (an empty value is a 400).
  return settle((await client()).GET("/v1/projects/{id}/competitors/panel", params({ id: projectId }, { timeframe: q.timeframe, engines: q.engines, ...(q.topics ? { topics: q.topics } : {}) })));
}

/** Track a detected entity: history is backfilled from stored facts — no capture, 0 credits (FR-CO-02a). */
export async function trackCompetitor(projectId: string, name: string, rootDomain: string | null): Promise<ApiResult<TrackedCompetitor>> {
  return settle((await client()).POST("/v1/projects/{id}/competitors", { ...params({ id: projectId }), body: { name, ...(rootDomain ? { root_domain: rootDomain } : {}) }, headers: { "Idempotency-Key": idempotencyKey("competitor-track") } }));
}

export async function untrackCompetitor(projectId: string, entityId: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/projects/{id}/competitors/{competitorId}", params({ id: projectId, competitorId: entityId })));
}

/** Generates the tasks the diagnosis implies, pre-linked to the loss (FR-CO-04b). */
export async function createRecoveryPlan(eventId: string): Promise<ApiResult<RecoveryPlan>> {
  return settle((await client()).POST("/v1/displacements/{id}/recovery-plan", { ...params({ id: eventId }), headers: { "Idempotency-Key": idempotencyKey("recovery-plan") } }));
}

export async function dismissDisplacement(eventId: string): Promise<ApiResult<DisplacementDismissal>> {
  return settle((await client()).POST("/v1/displacements/{id}/dismiss", params({ id: eventId })));
}

/** Undo a dismissal; the API records who restored it and when. */
export async function restoreDisplacement(eventId: string): Promise<ApiResult<DisplacementDismissal>> {
  return settle((await client()).POST("/v1/displacements/{id}/restore", params({ id: eventId })));
}

export type DisplacementKind = "presence_lost" | "position_lost" | "recommendation_lost" | "render_downgraded";

/** The displacement feed, filtered by kind and optionally including dismissed losses (FR-CO-03a). */
export async function getDisplacementFeed(projectId: string, f: { kind?: DisplacementKind; includeDismissed?: boolean } = {}): Promise<ApiResult<Displacement[]>> {
  return settle(
    (await client()).GET(
      "/v1/projects/{id}/displacements",
      params({ id: projectId }, { limit: "200", ...(f.kind ? { kind: f.kind } : {}), ...(f.includeDismissed ? { include_dismissed: "true" } : {}) }),
    ),
  );
}
