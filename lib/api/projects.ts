"use server";

import type { ApiResult, CreateProjectBody, CreateProjectResult, Discovery, GeneratePromptsResult, ProjectEngines, ProjectEnginesRead, ProjectEngineOverride, ProjectList, RenderingQuality, Topic, Topics } from "./contract";
import type { Fingerprint } from "./pending";

import { routeServed } from "./availability";
import { client, idempotencyKey, notAvailableYet, params, pending, settle } from "./transport";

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

/** Accepts low-confidence discovered fields the operator has confirmed; nothing is applied until this is called. */
export async function confirmDiscovery(projectId: string, fields: Record<string, { decision: "accept" }>): Promise<ApiResult<Discovery>> {
  const c = await client();
  return settle(c.POST("/v1/projects/{id}/discovery/confirm", { ...params({ id: projectId }), body: { fields } }));
}

/** One generation pass = 15 candidates. Generation is free; activation is what consumes slots. */
export async function generatePrompts(projectId: string, batchSize: number): Promise<ApiResult<GeneratePromptsResult>> {
  const c = await client();
  return settle(
    c.POST("/v1/projects/{id}/prompts/generate", {
      ...params({ id: projectId }),
      body: { batch_size: batchSize },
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

/** Undocumented endpoint (see pending.ts). A failure is non-blocking by design (FR-ONB-04). */
export async function fingerprintUrl(url: string): Promise<ApiResult<Fingerprint>> {
  return routeServed.urlFingerprint ? pending<Fingerprint>("POST", "/projects/fingerprint", { root_url: url }) : notAvailableYet("URL suggestions");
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
