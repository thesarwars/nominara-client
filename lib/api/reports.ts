"use server";

import type { ApiResult, MintShareTokenBody } from "./contract";
import type { MethodologyFooter, ReportExport, ReportSection, ScheduledReport } from "./pending";
import type { MintedShareToken, ShareToken, ShareTokenView } from "./contract";
import type { AgencyTheme } from "./contract";
import { client, idempotencyKey, params, pending, settle } from "./transport";

export async function listThemes(): Promise<ApiResult<AgencyTheme[]>> {
  return settle((await client()).GET("/v1/agency/theme"));
}

/** The non-removable footer, generated server-side for this project and timeframe (NFR-AGY-05). */
export async function getMethodology(projectId: string, timeframe: string): Promise<ApiResult<MethodologyFooter>> {
  return pending<MethodologyFooter>("GET", `/projects/${projectId}/reports/methodology?timeframe=${timeframe}`);
}

export async function exportReport(projectId: string, body: { format: "pdf" | "csv"; sections: ReportSection[]; timeframe: string; hide_competitors: boolean; hide_costs: boolean }): Promise<ApiResult<ReportExport>> {
  return pending<ReportExport>("POST", `/projects/${projectId}/reports/export`, body, { "Idempotency-Key": idempotencyKey("report-export") });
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
