"use server";

import type { ApiResult, PortalGrowthMap, PortalMatrix, PortalOverview, PortalTasks, SourceIndex } from "./contract";
import { routeServed } from "./availability";
import { client, notAvailableYet, pending, settle } from "./transport";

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

export async function getPortalSources(projectId: string, timeframe: string): Promise<ApiResult<SourceIndex>> {
  return routeServed.portalSources ? pending<SourceIndex>("GET", `/portal/sources?project=${projectId}&timeframe=${timeframe}`) : notAvailableYet("The sources list");
}

export async function getPortalMatrix(projectId: string, timeframe: string): Promise<ApiResult<PortalMatrix>> {
  return settle((await client()).GET("/v1/portal/matrix", portalQuery(projectId, timeframe)));
}
