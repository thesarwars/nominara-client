"use server";

import type { ApiResult, CancelRunResult, Run, RunEstimate, UndoRunResult } from "./contract";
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

/**
 * POST /v1/projects/{id}/runs/retry (STORY-195 AC4, decision 96b): the one FREE retry of a project's first run, when it failed completely. No price, no
 * confirmed-credits header; the Idempotency-Key makes a double click one retry. 409s carry `details.reason` (see lib/onboarding/free-retry.ts).
 */
export async function retryFirstRun(projectId: string): Promise<ApiResult<Run>> {
  const c = await client();
  return settle(c.POST("/v1/projects/{id}/runs/retry", { ...params({ id: projectId }), body: {}, headers: { "Idempotency-Key": idempotencyKey("run-retry") } }));
}

export async function getRun(runId: string): Promise<ApiResult<Run>> {
  return settle((await client()).GET("/v1/runs/{id}", params({ id: runId })));
}

/**
 * The 5-second undo below the escalation thresholds (FR-CST-03). A refusal is a 200 carrying a
 * code — callers must read `refusal`, not assume success.
 */
export async function undoRun(runId: string): Promise<ApiResult<UndoRunResult>> {
  return settle((await client()).POST("/v1/runs/{id}/undo", params({ id: runId })));
}

/** Cancels a queued or running scan; queued cells drain and the run reads `canceled`. */
export async function cancelRun(runId: string): Promise<ApiResult<CancelRunResult>> {
  return settle((await client()).POST("/v1/runs/{id}/cancel", params({ id: runId })));
}
