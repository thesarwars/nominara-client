"use server";

import type { ApiResult, GrowthMap, Scorecards } from "./contract";
import type { GeoDigest } from "./contract";
import { client, params, settle } from "./transport";

/**
 * NEW-A-14: no `topics`. Both endpoints' query schemas are .strict() (timeframe, engines, ...), so a
 * topics parameter is a 400; topic filtering is unbuilt (STORY-047) and the topic filter is hidden.
 */
export interface AnalyticsQuery {
  timeframe: string;
  engines: string;
  /** STORY-090 AC9: the custom range, `YYYY-MM-DD`. Sent only with `timeframe: "custom"`; the API bounds it by plan retention. */
  from?: string;
  to?: string;
}

/** The dates of a custom range, and only a custom range: a preset timeframe is never sent with leftover dates. */
const range = (q: AnalyticsQuery) => (q.timeframe === "custom" ? { from: q.from, to: q.to } : {});

export async function getScorecards(projectId: string, q: AnalyticsQuery): Promise<ApiResult<Scorecards>> {
  const c = await client();
  return settle(c.GET("/v1/projects/{id}/scorecards", params({ id: projectId }, { timeframe: q.timeframe, engines: q.engines, ...range(q) })));
}

export async function getGrowthMap(projectId: string, q: AnalyticsQuery): Promise<ApiResult<GrowthMap>> {
  const c = await client();
  return settle(
    c.GET(
      "/v1/projects/{id}/growth-map",
      // STORY-066 — no `granularity`: the server auto-selects it from the timeframe, and a mismatched one is a 400.
      params({ id: projectId }, { timeframe: q.timeframe, engines: q.engines, entities: "brand,competitors", ...range(q) }),
    ),
  );
}

export async function getGeoDigest(projectId: string): Promise<ApiResult<GeoDigest>> {
  return settle((await client()).GET("/v1/projects/{id}/geo-insights", params({ id: projectId })));
}
