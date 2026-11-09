"use server";

import type { ApiResult, PortalGrowthMap, PortalMatrix, PortalOverview, PortalSources, PortalTasks } from "./contract";
import { client, settle } from "./transport";

/** The portal reads scope by `?project=` (the token's own row bounds it server-side), not by a path id. */
function portalQuery(project: string, timeframe?: string) {
  return { params: { query: { project, ...(timeframe ? { timeframe } : {}) } } as never };
}

export async function getPortalOverview(timeframe?: "24h" | "7d" | "30d" | "90d" | string): Promise<ApiResult<PortalOverview>> {
  return settle((await client()).GET("/v1/portal/overview", { params: { query: timeframe ? { timeframe } : {} } } as never));
}

export async function getPortalGrowthMap(projectId: string, timeframe: string): Promise<ApiResult<PortalGrowthMap>> {
  return settle((await client()).GET("/v1/portal/growth-map", portalQuery(projectId, timeframe)));
}

export async function getPortalTasks(projectId: string): Promise<ApiResult<PortalTasks>> {
  return settle((await client()).GET("/v1/portal/tasks", portalQuery(projectId)));
}

export async function getPortalMatrix(projectId: string, timeframe: string): Promise<ApiResult<PortalMatrix>> {
  return settle((await client()).GET("/v1/portal/matrix", portalQuery(projectId, timeframe)));
}

/** The index is computed over 7, 30 and 90 days only: any other window (a 24-hour lock) is sent without one, and the API refuses it. */
export async function getPortalSources(projectId: string, timeframe?: string): Promise<ApiResult<PortalSources>> {
  const tf = timeframe === "7d" || timeframe === "30d" || timeframe === "90d" ? timeframe : undefined;
  return settle((await client()).GET("/v1/portal/sources", portalQuery(projectId, tf)));
}
