"use server";

import { cookies } from "next/headers";
import { parseSetCookie } from "@/lib/session/refresh";
import type { ApiResult, GscConnection, GscProjectConnection, GscCorrelation, GscOauthStart, GscPromptCandidates, GscSync } from "./contract";
import { client, params, settle } from "./transport";

const OAUTH_BINDING_COOKIE = "__Host-nominara-oauth-binding";

/**
 * GscController.start sets the browser-binding cookie on its reply; the callback refuses any grant without it. The browser never
 * calls the API, so this server action is the only place that cookie can be handed on. Only that one cookie is relayed.
 */
async function relayBindingCookie(res: Response): Promise<void> {
  const jar = await cookies();
  for (const raw of res.headers.getSetCookie()) {
    const c = parseSetCookie(raw);
    if (c.name !== OAUTH_BINDING_COOKIE) continue;
    jar.set(c.name, c.value, { httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, path: c.path, maxAge: c.maxAge });
  }
}

/** Starts consent. Read-only scope is fixed server-side (FR-GSC-01a); needs a fresh step-up (401 step_up_required). */
export async function startGscOauth(projectId: string, propertyUrl: string): Promise<ApiResult<GscOauthStart>> {
  return settle((await client({ onResponse: relayBindingCookie })).POST("/v1/integrations/gsc/oauth/start", { body: { project_id: projectId, property_url: propertyUrl } }));
}

/** The project's active connection, or `{ connection: null }` when none is connected (project:read). Carries the id the two routes below need. */
export async function getProjectGscConnection(projectId: string): Promise<ApiResult<GscProjectConnection>> {
  return settle((await client()).GET("/v1/projects/{id}/gsc", params({ id: projectId })));
}

/** By connection id: the connect callback returns it, and no read served for a project does. */
export async function getGscConnection(connectionId: string): Promise<ApiResult<GscConnection>> {
  return settle((await client()).GET("/v1/integrations/gsc/{id}", params({ id: connectionId })));
}

/** 204; synced history is kept. */
export async function disconnectGsc(connectionId: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/integrations/gsc/{id}", params({ id: connectionId })));
}

/** Queues one sync, 0 credits. */
export async function syncGsc(connectionId: string): Promise<ApiResult<GscSync>> {
  return settle((await client()).POST("/v1/integrations/gsc/{id}/sync", params({ id: connectionId })));
}

export async function getGscCorrelation(projectId: string, timeframe: string): Promise<ApiResult<GscCorrelation>> {
  return settle((await client()).GET("/v1/projects/{id}/gsc/correlation", params({ id: projectId }, { timeframe })));
}

/** Real Search Console queries as prompt candidates (project:read, 0 credits). Classic report only: the API labels each "real Google query" and carries no volume estimate. */
export async function getGscPromptCandidates(projectId: string, timeframe: string): Promise<ApiResult<GscPromptCandidates>> {
  return settle((await client()).GET("/v1/projects/{id}/gsc/prompt-candidates", params({ id: projectId }, { timeframe })));
}
