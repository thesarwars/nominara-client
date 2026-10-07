"use server";

import type { ApiResult, GrowthMap, Scorecards } from "./contract";
import type { GeoDigest } from "./contract";
import { client, params, settle } from "./transport";

export interface AnalyticsQuery {
  timeframe: string;
  engines: string;
  topics: string;
}

export async function getScorecards(projectId: string, q: AnalyticsQuery): Promise<ApiResult<Scorecards>> {
  const c = await client();
  return settle(c.GET("/v1/projects/{id}/scorecards", params({ id: projectId }, { timeframe: q.timeframe, engines: q.engines, topics: q.topics })));
}

export async function getGrowthMap(projectId: string, q: AnalyticsQuery): Promise<ApiResult<GrowthMap>> {
  const c = await client();
  return settle(
    c.GET(
      "/v1/projects/{id}/growth-map",
      params({ id: projectId }, { timeframe: q.timeframe, engines: q.engines, topics: q.topics, entities: "brand,competitors", granularity: "day" }),
    ),
  );
}

export async function getGeoDigest(projectId: string): Promise<ApiResult<GeoDigest>> {
  return settle((await client()).GET("/v1/projects/{id}/geo-insights", params({ id: projectId })));
}
