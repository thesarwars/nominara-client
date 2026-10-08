"use server";

import type { ApiResult, GrowthMap } from "./contract";
import type { MethodologyFooter } from "./contract";
import type { Task } from "./pending";
import type { PortalTab } from "./contract";
import type { AgencyTheme, SourceIndex } from "./contract";
import { pending } from "./transport";

/** The portal's read surface (api-specification §3 Agency, sharing & portal). GET only. */
export interface PortalOverview {
  agency: string;
  theme: AgencyTheme;
  label: string;
  tabs: PortalTab[];
  hide_competitors: boolean;
  hide_costs: boolean;
  timeframe: string;
  timeframe_locked: boolean;
  projects: { id: string; name: string; visibility: number | null; delta: number | null; confidence: "low" | "medium" | "high"; sentiment: number | null; citations: number; footer: MethodologyFooter }[];
}

export interface PortalTasks {
  completed: { title: string; completed_at: string | null; measured: Task["measured"] }[];
  open: { title: string; severity: Task["severity"]; status: Task["status"] }[];
}

export async function getPortalOverview(timeframe?: string): Promise<ApiResult<PortalOverview>> {
  return pending<PortalOverview>("GET", `/portal/overview${timeframe ? `?timeframe=${timeframe}` : ""}`);
}

export async function getPortalGrowthMap(projectId: string, timeframe: string): Promise<ApiResult<GrowthMap>> {
  return pending<GrowthMap>("GET", `/portal/growth-map?project=${projectId}&timeframe=${timeframe}`);
}

export async function getPortalTasks(projectId: string): Promise<ApiResult<PortalTasks>> {
  return pending<PortalTasks>("GET", `/portal/tasks?project=${projectId}`);
}

export async function getPortalSources(projectId: string, timeframe: string): Promise<ApiResult<SourceIndex>> {
  return pending<SourceIndex>("GET", `/portal/sources?project=${projectId}&timeframe=${timeframe}`);
}

export async function getPortalMatrix(projectId: string, timeframe: string): Promise<ApiResult<{ engines: { engine_key: string; visibility_score: number | null; presence_rate: number | null; share_of_voice: number | null }[] }>> {
  return pending("GET", `/portal/matrix?project=${projectId}&timeframe=${timeframe}`);
}
