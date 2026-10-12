"use server";

import type { ActivatePromptsResult, ApiResult, Displacement, CreatePromptResult, GeneratePromptsResult, Matrix, PromptList, PromptListItem, ResultDocument, Topic, UpdatePromptBody } from "./contract";
import type { ReparseDiff } from "./pending";

import { routeServed } from "./availability";
import { MAX_PAGES } from "./paging";
import { client, idempotencyKey, notAvailableYet, params, pending, settle } from "./transport";

/**
 * Every prompt of the project (STORY-134): follows `pagination.cursor_next`, bounded by MAX_PAGES, so a project over
 * one page is read whole instead of cut at 200. An API that returns no cursor is a single request. A failed page is
 * the error (a silently shorter list is a false answer); the counts in `summary` are the first page's, they are not per page.
 */
export async function listPrompts(projectId: string): Promise<ApiResult<PromptList>> {
  const c = await client();
  const prompts: PromptList["prompts"] = [];
  let cursor: string | undefined;
  for (let n = 0; n < MAX_PAGES; n++) {
    const r = await settle<PromptList>(c.GET("/v1/projects/{id}/prompts", params({ id: projectId }, { limit: "200", cursor })));
    if (!r.ok) return r;
    prompts.push(...r.data.prompts);
    if (!r.pagination?.has_more || !r.pagination.cursor_next) return { ...r, data: { ...r.data, prompts } };
    cursor = r.pagination.cursor_next;
  }
  return { ok: false, status: 503, error: { code: "degraded", message: "The prompt list did not end.", request_id: "" }, wallet: null };
}

/** Manual prompt — always 0 credits (FR-PA-03a). */
export async function createPrompt(projectId: string, text: string): Promise<ApiResult<CreatePromptResult>> {
  const c = await client();
  return settle(c.POST("/v1/projects/{id}/prompts", { ...params({ id: projectId }), body: { text }, headers: { "Idempotency-Key": idempotencyKey("prompt-create") } }));
}

export async function updatePrompt(promptId: string, body: UpdatePromptBody): Promise<ApiResult<PromptListItem>> {
  const c = await client();
  return settle(c.PATCH("/v1/prompts/{id}", { ...params({ id: promptId }), body }) as never);
}

/** One batch of 15 candidates. Generating is free; activation is what is priced. */
export async function generateBatch(projectId: string, topicHint?: string): Promise<ApiResult<GeneratePromptsResult>> {
  const c = await client();
  return settle(
    c.POST("/v1/projects/{id}/prompts/generate", {
      ...params({ id: projectId }),
      body: { batch_size: 15, ...(topicHint ? { topic_hint: topicHint } : {}) },
      headers: { "Idempotency-Key": idempotencyKey("prompts-generate") },
    }),
  );
}

export async function activatePrompts(projectId: string, promptIds: string[]): Promise<ApiResult<ActivatePromptsResult>> {
  const c = await client();
  return settle(c.POST("/v1/projects/{id}/prompts/activate", { ...params({ id: projectId }), body: { prompt_ids: promptIds }, headers: { "Idempotency-Key": idempotencyKey("prompts-activate") } }));
}

export async function getMatrix(projectId: string, q: { timeframe: string; engines: string }): Promise<ApiResult<Matrix>> {
  const c = await client();
  return settle(c.GET("/v1/projects/{id}/matrix", params({ id: projectId }, { timeframe: q.timeframe, engines: q.engines })));
}

export async function getResult(resultId: string): Promise<ApiResult<ResultDocument>> {
  return settle((await client()).GET("/v1/results/{id}", params({ id: resultId }, { include: "raw" })));
}

/** 302 to a 60-second pre-signed URL in the API; surfaced here as the URL itself. 0 credits. */
export async function getRawUrl(resultId: string): Promise<ApiResult<{ url: string }>> {
  return routeServed.rawResponse ? pending<{ url: string }>("GET", `/results/${resultId}/raw`) : notAvailableYet("The raw response");
}

/** Re-scores the stored capture — no new capture, 0 credits (FR-PA-08). */
export async function reparseResult(resultId: string): Promise<ApiResult<ReparseDiff>> {
  return routeServed.reparse ? pending<ReparseDiff>("POST", `/results/${resultId}/reparse`, {}, { "Idempotency-Key": idempotencyKey("reparse") }) : notAvailableYet("Re-parse");
}

export async function getDisplacements(projectId: string): Promise<ApiResult<Displacement[]>> {
  return settle((await client()).GET("/v1/projects/{id}/displacements", params({ id: projectId }, { limit: "200" })));
}

export async function renameTopic(topicId: string, label: string): Promise<ApiResult<Topic>> {
  return settle((await client()).PATCH("/v1/topics/{id}", { ...params({ id: topicId }), body: { label } }));
}
