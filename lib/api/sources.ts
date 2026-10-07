"use server";

import type { ApiResult } from "./contract";
import type { Playbook, SourceIndex } from "./pending";
import { pending } from "./transport";

export async function getSourceIndex(projectId: string, timeframe: string): Promise<ApiResult<SourceIndex>> {
  return pending<SourceIndex>("GET", `/projects/${projectId}/sources?timeframe=${timeframe}`);
}

export async function getPlaybook(projectId: string, domain: string): Promise<ApiResult<Playbook>> {
  return pending<Playbook>("GET", `/projects/${projectId}/sources/${encodeURIComponent(domain)}/playbook`);
}
