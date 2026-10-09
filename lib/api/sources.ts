"use server";

import type { ApiResult } from "./contract";
import type { Playbook, SourceIndex } from "./contract";
import { client, params, settle } from "./transport";

export async function getSourceIndex(projectId: string, timeframe: string): Promise<ApiResult<SourceIndex>> {
  return settle((await client()).GET("/v1/projects/{id}/sources", params({ id: projectId }, { timeframe })));
}

export async function getPlaybook(projectId: string, domain: string): Promise<ApiResult<Playbook>> {
  return settle((await client()).GET("/v1/projects/{id}/sources/{domain}/playbook", params({ id: projectId, domain })));
}
