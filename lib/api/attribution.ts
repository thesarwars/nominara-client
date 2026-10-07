"use server";

import type { ApiResult } from "./contract";
import type { Attribution, AttributionConfig } from "./pending";
import { pending } from "./transport";

export async function getAttributionConfig(projectId: string): Promise<ApiResult<AttributionConfig>> {
  return pending<AttributionConfig>("GET", `/projects/${projectId}/attribution/config`);
}

/** Returns the one-line snippet; the section shows a live receiving-data state after this. */
export async function enableAttribution(projectId: string): Promise<ApiResult<AttributionConfig>> {
  return pending<AttributionConfig>("POST", `/projects/${projectId}/attribution/config`, {});
}

export async function disableAttribution(projectId: string): Promise<ApiResult<null>> {
  return pending<null>("DELETE", `/projects/${projectId}/attribution/config`);
}

export async function getAttribution(projectId: string, timeframe: string): Promise<ApiResult<Attribution>> {
  return pending<Attribution>("GET", `/projects/${projectId}/attribution?timeframe=${timeframe}`);
}
