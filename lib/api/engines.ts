"use server";

import type { ApiResult, EngineStatus, ProjectEngineHealth } from "./contract";
import { client, params, settle } from "./transport";

/**
 * STORY-031 AC7/AC11 — the per-engine status read (GET /v1/engines/status, `workspace:read`). The body is GLOBAL (engines,
 * engine_health and the breaker; no tenant field), so it answers "is this a platform problem or a vendor one" on first paint,
 * before any `engine.degraded` realtime event has arrived. The API sends `Cache-Control: private, max-age=30`.
 */
export async function getEngineStatus(): Promise<ApiResult<EngineStatus>> {
  return settle((await client()).GET("/v1/engines/status"));
}

/** STORY-090 AC7/AC8 (`tracking:read`): the health of the engines ENABLED for this project, read from the catalog and the breaker, so it survives a reload. */
export async function getProjectEngineHealth(projectId: string): Promise<ApiResult<ProjectEngineHealth>> {
  return settle((await client()).GET("/v1/projects/{id}/engine-health", params({ id: projectId })));
}
