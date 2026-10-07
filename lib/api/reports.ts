"use server";

import type { ApiResult } from "./contract";
import type { AgencyTheme, MethodologyFooter, MintedShareToken, PortalTab, ReportExport, ReportSection, ScheduledReport, ShareToken, ShareTokenView } from "./pending";
import { idempotencyKey, pending } from "./transport";

export async function listThemes(): Promise<ApiResult<AgencyTheme[]>> {
  return pending<AgencyTheme[]>("GET", "/agency/theme");
}

/** The non-removable footer, generated server-side for this project and timeframe (NFR-AGY-05). */
export async function getMethodology(projectId: string, timeframe: string): Promise<ApiResult<MethodologyFooter>> {
  return pending<MethodologyFooter>("GET", `/projects/${projectId}/reports/methodology?timeframe=${timeframe}`);
}

export async function exportReport(projectId: string, body: { format: "pdf" | "csv"; sections: ReportSection[]; timeframe: string; hide_competitors: boolean; hide_costs: boolean }): Promise<ApiResult<ReportExport>> {
  return pending<ReportExport>("POST", `/projects/${projectId}/reports/export`, body, { "Idempotency-Key": idempotencyKey("report-export") });
}

export async function listShareTokens(): Promise<ApiResult<ShareToken[]>> {
  return pending<ShareToken[]>("GET", "/share-tokens");
}

export async function mintShareToken(body: {
  label: string;
  scope_project_ids: string[];
  scope_tabs: PortalTab[];
  hide_competitors: boolean;
  hide_costs: boolean;
  timeframe_lock: "30d" | "90d" | null;
  password: string | null;
  acknowledge_no_password: boolean;
  allowed_email_domains: string[];
  max_views: number | null;
  expires_at: string | null;
}): Promise<ApiResult<MintedShareToken>> {
  return pending<MintedShareToken>("POST", "/share-tokens", body, { "Idempotency-Key": idempotencyKey("share-token") });
}

/** Revocation is immediate, including for an open portal session (FR-AGY-01m). */
export async function revokeShareToken(id: string): Promise<ApiResult<ShareToken>> {
  return pending<ShareToken>("DELETE", `/share-tokens/${id}`);
}

export async function getShareTokenViews(id: string): Promise<ApiResult<ShareTokenView[]>> {
  return pending<ShareTokenView[]>("GET", `/share-tokens/${id}/views`);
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
