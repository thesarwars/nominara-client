"use server";

import type { ActivatePromptsResult, ApiResult, CreatePromptResult, GeneratePromptsResult, Matrix, PromptList, PromptListItem, ResultDocument, Topic, UpdatePromptBody } from "./contract";
import type { Displacement, ReparseDiff } from "./pending";

import { client, idempotencyKey, params, pending, settle } from "./transport";

export async function listPrompts(projectId: string): Promise<ApiResult<PromptList>> {
  return settle((await client()).GET("/v1/projects/{id}/prompts", params({ id: projectId }, { limit: "200" })));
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
  return pending<{ url: string }>("GET", `/results/${resultId}/raw`);
}

/** Re-scores the stored capture — no new capture, 0 credits (FR-PA-08). */
export async function reparseResult(resultId: string): Promise<ApiResult<ReparseDiff>> {
  return pending<ReparseDiff>("POST", `/results/${resultId}/reparse`, {}, { "Idempotency-Key": idempotencyKey("reparse") });
}

export async function getDisplacements(projectId: string): Promise<ApiResult<Displacement[]>> {
  return pending<Displacement[]>("GET", `/projects/${projectId}/displacements`);
}

export async function renameTopic(topicId: string, label: string): Promise<ApiResult<Topic>> {
  return settle((await client()).PATCH("/v1/topics/{id}", { ...params({ id: topicId }), body: { label } }));
}
