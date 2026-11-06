"use server";

import type { ApiResult, MethodologyFooter, ScheduleDelivery, ScheduledReport, ScheduledReportBody, MintShareTokenBody, ReportExport, ReportExportBody } from "./contract";
import type { MintedShareToken, ShareToken, ShareTokenView } from "./contract";
import type { AgencyThemeAdmin } from "./contract";
import { readAllPages } from "./paging";
import { client, idempotencyKey, params, settle } from "./transport";

export async function listThemes(): Promise<ApiResult<AgencyThemeAdmin[]>> {
  return readAllPages<AgencyThemeAdmin>((cursor) => settle<AgencyThemeAdmin[]>(client().then((c) => c.GET("/v1/agency/theme", params({}, { cursor })))), "The theme list did not end.");
}

/** The non-removable footer, generated server-side for this project and timeframe (NFR-AGY-05). */
export async function getMethodology(projectId: string, timeframe: string): Promise<ApiResult<MethodologyFooter>> {
  return settle((await client()).GET("/v1/projects/{id}/reports/methodology", params({ id: projectId }, { timeframe })));
}

/** Free: exports never cost credits. The footer is baked into the artifact server-side and echoed here. */
export async function exportReport(projectId: string, body: ReportExportBody): Promise<ApiResult<ReportExport>> {
  return settle((await client()).POST("/v1/projects/{id}/reports/export", { ...params({ id: projectId }), body, headers: { "Idempotency-Key": idempotencyKey("report-export") } }));
}

/** Owner/admin only (agency:branding). Stops the emailed 7-day link for this export; the answer is stable on repeat. */
export async function revokeReportLink(exportId: string): Promise<ApiResult<{ export_id: string; link_revoked_at: string }>> {
  return settle((await client()).POST("/v1/exports/{id}/revoke-link", { ...params({ id: exportId }), headers: { "Idempotency-Key": idempotencyKey("report-link-revoke") } }));
}

export async function listShareTokens(): Promise<ApiResult<ShareToken[]>> {
  return readAllPages<ShareToken>((cursor) => settle<ShareToken[]>(client().then((c) => c.GET("/v1/share-tokens", params({}, { cursor })))), "The share link list did not end.");
}

export async function mintShareToken(body: MintShareTokenBody): Promise<ApiResult<MintedShareToken>> {
  return settle((await client()).POST("/v1/share-tokens", { body, headers: { "Idempotency-Key": idempotencyKey("share-token") } }));
}

/** Revocation is immediate, including for an open portal session (FR-AGY-01m). */
export async function revokeShareToken(id: string): Promise<ApiResult<ShareToken>> {
  return settle((await client()).DELETE("/v1/share-tokens/{id}", params({ id })));
}

/** One page of a link's access log, newest first; `pagination.cursor_next` is the next page (the screen offers "Load more"). */
export async function getShareTokenViews(id: string, cursor?: string): Promise<ApiResult<ShareTokenView[]>> {
  return settle((await client()).GET("/v1/share-tokens/{id}/views", params({ id }, { cursor })));
}

export async function listSchedules(): Promise<ApiResult<ScheduledReport[]>> {
  return readAllPages<ScheduledReport>((cursor) => settle<ScheduledReport[]>(client().then((c) => c.GET("/v1/scheduled-reports", params({}, { cursor })))), "The schedule list did not end.");
}

export async function createSchedule(body: ScheduledReportBody): Promise<ApiResult<ScheduledReport>> {
  return settle((await client()).POST("/v1/scheduled-reports", { body }));
}

export async function setSchedulePaused(id: string, paused: boolean): Promise<ApiResult<ScheduledReport>> {
  return settle((await client()).PATCH("/v1/scheduled-reports/{id}", { ...params({ id }), body: { paused } }));
}

export async function deleteSchedule(id: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/scheduled-reports/{id}", params({ id })));
}

/** Queues one delivery now; the answer is that delivery (status sending | delivered | failed | skipped_cap | logged; a "sending" row settles later). */
export async function sendScheduleNow(id: string): Promise<ApiResult<ScheduleDelivery>> {
  return settle((await client()).POST("/v1/scheduled-reports/{id}/send-now", params({ id })));
}
