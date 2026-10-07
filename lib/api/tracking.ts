"use server";

import type { ApiResult, Run, RunEstimate } from "./contract";
import { client, idempotencyKey, params, settle } from "./transport";

/** Free. Returns the exact flat price, the wallet after, and whether the modal is required. */
export async function estimateRun(projectId: string): Promise<ApiResult<RunEstimate>> {
  const c = await client();
  return settle(c.POST("/v1/projects/{id}/runs/estimate", { ...params({ id: projectId }), body: {} as never }));
}

/** Manual deep scan — one flat price, no scope in the body; echoes the figure shown (FR-CST-02). */
export async function triggerDeepScan(projectId: string, confirmedCredits: number, key = idempotencyKey("deep-scan")): Promise<ApiResult<Run>> {
  const c = await client();
  return settle(
    c.POST("/v1/projects/{id}/runs", {
      ...params({ id: projectId }),
      body: {},
      headers: { "Idempotency-Key": key, "X-Nominara-Confirmed-Credits": String(confirmedCredits) },
    }),
  );
}

export async function getRun(runId: string): Promise<ApiResult<Run>> {
  return settle((await client()).GET("/v1/runs/{id}", params({ id: runId })));
}

/** The 5-second undo below the escalation thresholds (FR-CST-03). */
export async function undoRun(runId: string): Promise<ApiResult<unknown>> {
  return settle((await client()).POST("/v1/runs/{id}/undo", params({ id: runId })));
}
