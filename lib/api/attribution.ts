"use server";

import type { ApiResult, AttributionConfigState, AttributionConfig, AttributionReport } from "./contract";
import { client, params, settle } from "./transport";

/** `config: null` is the "nothing connected" state, not an error. */
export async function getAttributionConfig(projectId: string): Promise<ApiResult<AttributionConfigState>> {
  return settle((await client()).GET("/v1/projects/{id}/attribution/config", params({ id: projectId })));
}

/** The script method only. Needs a fresh step-up (401 step_up_required); the origins are the ones the beacon may be sent from. */
export async function enableAttribution(projectId: string, allowedOrigins: string[]): Promise<ApiResult<AttributionConfig>> {
  return settle((await client()).POST("/v1/projects/{id}/attribution/config", { ...params({ id: projectId }), body: { method: "script", allowed_origins: allowedOrigins } }));
}

export async function getAttribution(projectId: string, timeframe: string): Promise<ApiResult<AttributionReport>> {
  return settle((await client()).GET("/v1/projects/{id}/attribution", params({ id: projectId }, { timeframe })));
}
