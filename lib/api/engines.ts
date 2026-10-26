"use server";

import type { ApiResult, EngineStatus } from "./contract";
import { client, settle } from "./transport";

/**
 * STORY-031 AC7/AC11 — the per-engine status read (GET /v1/engines/status, `workspace:read`). The body is GLOBAL (engines,
 * engine_health and the breaker; no tenant field), so it answers "is this a platform problem or a vendor one" on first paint,
 * before any `engine.degraded` realtime event has arrived. The API sends `Cache-Control: private, max-age=30`.
 */
export async function getEngineStatus(): Promise<ApiResult<EngineStatus>> {
  return settle((await client()).GET("/v1/engines/status"));
}
