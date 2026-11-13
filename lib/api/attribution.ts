"use server";

import type { ApiResult, AttributionConfigState, AttributionConfig, AttributionReport, ReportExport } from "./contract";
import { client, idempotencyKey, params, settle } from "./transport";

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

/**
 * PENDING (STORY-116 AC19): the Attribution section's own export. The endpoint is the served `POST /v1/projects/{id}/reports/export`, but
 * its `sections` is a closed list with no attribution entry, so the typed body rejects `["attribution"]` and the body is cast. The answer is
 * the existing `ReportExport`, whose artifact the API stamps with the measured-floor caveat and the methodology footer (the interface
 * cannot, and does not, add them). Remove the cast when the contract gains the entry; until the API accepts it, the screen shows its
 * export-failed toast.
 */
export async function exportAttributionSection(projectId: string, body: { format: "pdf" | "csv"; timeframe: string }): Promise<ApiResult<ReportExport>> {
  const request = { ...body, sections: ["attribution"], hide_competitors: false, hide_costs: false } as never;
  return settle((await client()).POST("/v1/projects/{id}/reports/export", { ...params({ id: projectId }), body: request, headers: { "Idempotency-Key": idempotencyKey("attribution-export") } }));
}
