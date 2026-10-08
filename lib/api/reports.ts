"use server";

import type { ApiResult, MethodologyFooter, MintShareTokenBody, ReportExport, ReportExportBody } from "./contract";
import type { ScheduledReport } from "./pending";
import type { MintedShareToken, ShareToken, ShareTokenView } from "./contract";
import type { AgencyTheme } from "./contract";
import { client, idempotencyKey, params, pending, settle } from "./transport";

export async function listThemes(): Promise<ApiResult<AgencyTheme[]>> {
  return settle((await client()).GET("/v1/agency/theme"));
}

/** The non-removable footer, generated server-side for this project and timeframe (NFR-AGY-05). */
export async function getMethodology(projectId: string, timeframe: string): Promise<ApiResult<MethodologyFooter>> {
  return settle((await client()).GET("/v1/projects/{id}/reports/methodology", params({ id: projectId }, { timeframe })));
}

/** Free: exports never cost credits. The footer is baked into the artifact server-side and echoed here. */
export async function exportReport(projectId: string, body: ReportExportBody): Promise<ApiResult<ReportExport>> {
  return settle((await client()).POST("/v1/projects/{id}/reports/export", { ...params({ id: projectId }), body, headers: { "Idempotency-Key": idempotencyKey("report-export") } }));
}

export async function listShareTokens(): Promise<ApiResult<ShareToken[]>> {
  return settle((await client()).GET("/v1/share-tokens"));
}

export async function mintShareToken(body: MintShareTokenBody): Promise<ApiResult<MintedShareToken>> {
  return settle((await client()).POST("/v1/share-tokens", { body, headers: { "Idempotency-Key": idempotencyKey("share-token") } }));
}

/** Revocation is immediate, including for an open portal session (FR-AGY-01m). */
export async function revokeShareToken(id: string): Promise<ApiResult<ShareToken>> {
  return settle((await client()).DELETE("/v1/share-tokens/{id}", params({ id })));
}

export async function getShareTokenViews(id: string): Promise<ApiResult<ShareTokenView[]>> {
  return settle((await client()).GET("/v1/share-tokens/{id}/views", params({ id })));
}

export async function listSchedules(): Promise<ApiResult<ScheduledReport[]>> {
  return pending<ScheduledReport[]>("GET", "/scheduled-reports");
}

export async function createSchedule(body: Omit<ScheduledReport, "id" | "paused" | "next_run_at" | "deliveries">): Promise<ApiResult<ScheduledReport>> {
  return pending<ScheduledReport>("POST", "/scheduled-reports", body, { "Idempotency-Key": idempotencyKey("schedule") });
}

export async function setSchedulePaused(id: string, paused: boolean): Promise<ApiResult<ScheduledReport>> {
  return pending<ScheduledReport>("PATCH", `/scheduled-reports/${id}`, { paused });
}

export async function deleteSchedule(id: string): Promise<ApiResult<null>> {
  return pending<null>("DELETE", `/scheduled-reports/${id}`);
}

export async function sendScheduleNow(id: string): Promise<ApiResult<ScheduledReport>> {
  return pending<ScheduledReport>("POST", `/scheduled-reports/${id}/send-now`, {}, { "Idempotency-Key": idempotencyKey("send-now") });
}
