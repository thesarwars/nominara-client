"use server";

import type { ApiResult, CreateProjectBody, CreateProjectResult, Discovery, GeneratePromptsResult, ProjectList, Topic, Topics } from "./contract";
import type { Fingerprint, RenderingAttributes } from "./pending";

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

export async function getRenderingAttributes(projectId: string): Promise<ApiResult<RenderingAttributes>> {
  return routeServed.renderingQuality ? pending<RenderingAttributes>("GET", `/projects/${projectId}/rendering-quality`) : notAvailableYet("Rendering detail");
}

/** Undocumented endpoint (see pending.ts). A failure is non-blocking by design (FR-ONB-04). */
export async function fingerprintUrl(url: string): Promise<ApiResult<Fingerprint>> {
  return routeServed.urlFingerprint ? pending<Fingerprint>("POST", "/projects/fingerprint", { root_url: url }) : notAvailableYet("URL suggestions");
}
