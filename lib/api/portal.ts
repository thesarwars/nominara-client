"use server";

import type { ApiResult, PortalGrowthMap, PortalMatrix, PortalTasks } from "./contract";
import type { MethodologyFooter, PortalTab } from "./contract";
import type { AgencyTheme, SourceIndex } from "./contract";
import { client, pending, settle } from "./transport";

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

/** The portal reads scope by `?project=` (the token's own row bounds it server-side), not by a path id. */
function portalQuery(project: string, timeframe?: string) {
  return { params: { query: { project, ...(timeframe ? { timeframe } : {}) } } as never };
}

export async function getPortalOverview(timeframe?: string): Promise<ApiResult<PortalOverview>> {
  return pending<PortalOverview>("GET", `/portal/overview${timeframe ? `?timeframe=${timeframe}` : ""}`);
}

export async function getPortalGrowthMap(projectId: string, timeframe: string): Promise<ApiResult<PortalGrowthMap>> {
  return settle((await client()).GET("/v1/portal/growth-map", portalQuery(projectId, timeframe)));
}

export async function getPortalTasks(projectId: string): Promise<ApiResult<PortalTasks>> {
  return settle((await client()).GET("/v1/portal/tasks", portalQuery(projectId)));
}

export async function getPortalSources(projectId: string, timeframe: string): Promise<ApiResult<SourceIndex>> {
  return pending<SourceIndex>("GET", `/portal/sources?project=${projectId}&timeframe=${timeframe}`);
}

export async function getPortalMatrix(projectId: string, timeframe: string): Promise<ApiResult<PortalMatrix>> {
  return settle((await client()).GET("/v1/portal/matrix", portalQuery(projectId, timeframe)));
}
