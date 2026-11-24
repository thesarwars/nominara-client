"use server";

import type { ApiResult, CreateProjectBody, ProjectBenchmark, Fingerprint, CreateProjectResult, Discovery, GeneratePromptsAccepted, ProjectEngines, ProjectEnginesRead, ProjectEngineOverride, ProjectList, RenderingQuality, Topic, Topics } from "./contract";
import { client, idempotencyKey, params, settle } from "./transport";

export async function listProjects(): Promise<ApiResult<ProjectList>> {
  return settle((await client()).GET("/v1/projects"));
}

export async function createProject(body: CreateProjectBody): Promise<ApiResult<CreateProjectResult>> {
  const c = await client();
  return settle(c.POST("/v1/projects", { body, headers: { "Idempotency-Key": idempotencyKey("proj-create") } }));
}

export async function getDiscovery(projectId: string): Promise<ApiResult<Discovery>> {
  return settle((await client()).GET("/v1/projects/{id}/discovery", params({ id: projectId })));
}

/** GET /v1/projects/{id}/benchmark (STORY-176): the project's category-relative values, free. `engines: null` means no aggregate is published (fewer than 20 workspaces, or no category). */
export async function getProjectBenchmark(projectId: string): Promise<ApiResult<ProjectBenchmark>> {
  return settle((await client()).GET("/v1/projects/{id}/benchmark", params({ id: projectId })));
}

/** Accepts low-confidence discovered fields the operator has confirmed, or overrides one with a value they chose (a category change); nothing is applied until this is called. */
export async function confirmDiscovery(projectId: string, fields: Record<string, { decision: "accept" } | { decision: "override"; value: string | string[] }>): Promise<ApiResult<Discovery>> {
  const c = await client();
  return settle(c.POST("/v1/projects/{id}/discovery/confirm", { ...params({ id: projectId }), body: { fields } }));
}

/** STORY-044 AC5: accepts discovery's proposed competitors, which creates the tracked rows up to the plan's cap (re-confirming one already tracked is a no-op). */
export async function confirmProposedCompetitors(projectId: string, competitors: { name: string; root_domain?: string }[]): Promise<ApiResult<Discovery>> {
  const c = await client();
  return settle(c.POST("/v1/projects/{id}/discovery/confirm", { ...params({ id: projectId }), body: { competitors } }));
}

/** One generation pass = 15 candidates. `passes` (1-4) is sent as the API's `batch_size`, which counts variants PER ARCHETYPE (15 archetypes), not prompts: 1 pass = 15 prompts. Generation is free; activation is what consumes slots. Answers 202 (decision 95a): read the pass with `getPromptGeneration`. */
export async function generatePrompts(projectId: string, passes: number): Promise<ApiResult<GeneratePromptsAccepted>> {
  const c = await client();
  return settle(
    c.POST("/v1/projects/{id}/prompts/generate", {
      ...params({ id: projectId }),
      body: { batch_size: passes },
      headers: { "Idempotency-Key": idempotencyKey("prompts-generate") },
    }),
  );
}

export async function getTopics(projectId: string): Promise<ApiResult<Topic[]>> {
  const r = await settle<Topics>((await client()).GET("/v1/projects/{id}/topics", params({ id: projectId })));
  return r.ok ? { ...r, data: r.data.topics } : r;
}

export async function getRenderingQuality(projectId: string): Promise<ApiResult<RenderingQuality>> {
  return settle((await client()).GET("/v1/projects/{id}/rendering-quality", params({ id: projectId })));
}

/** POST /v1/projects/fingerprint (STORY-195): suggestions read from the page, free, before any project exists. A failure, or `status: "unavailable"`, never blocks creation (FR-ONB-04). */
export async function fingerprintUrl(url: string): Promise<ApiResult<Fingerprint>> {
  return settle((await client()).POST("/v1/projects/fingerprint", { body: { root_url: url } }));
}

/** GET /v1/projects/{id}/engines (project:read): the saved overrides and the effective set (overrides applied over the defaults). */
export async function getProjectEngines(projectId: string): Promise<ApiResult<ProjectEnginesRead>> {
  return settle((await client()).GET("/v1/projects/{id}/engines", params({ id: projectId })));
}

/**
 * PUT /v1/projects/{id}/engines (project:update): per-engine overrides only. An engine that is not listed is left as it was, so the caller
 * sends just what the operator changed. The answer is the effective set after the write; GET reads it back.
 */
export async function updateProjectEngines(projectId: string, engines: ProjectEngineOverride[]): Promise<ApiResult<ProjectEngines>> {
  return settle((await client()).PUT("/v1/projects/{id}/engines", { ...params({ id: projectId }), body: { engines } }));
}
