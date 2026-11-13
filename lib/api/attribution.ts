"use server";

import type { ApiResult, AttributionConfigState, AttributionConfig, AttributionReport, ReportExport, ReportExportBody } from "./contract";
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
 * STORY-116 AC19: the Attribution section's own export, the served `POST /v1/projects/{id}/reports/export` with the `attribution`
 * section. The artifact carries the measured-floor caveat (METRIC_COPY.attribution_floor) and the methodology footer, stamped in by
 * the API; the interface cannot, and does not, add them.
 */
export async function exportAttributionSection(projectId: string, body: { format: "pdf" | "csv"; timeframe: ReportExportBody["timeframe"] }): Promise<ApiResult<ReportExport>> {
  return settle((await client()).POST("/v1/projects/{id}/reports/export", { ...params({ id: projectId }), body: { ...body, sections: ["attribution"], hide_competitors: false, hide_costs: false }, headers: { "Idempotency-Key": idempotencyKey("attribution-export") } }));
}
