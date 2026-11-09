"use server";

import type { ApiResult, GscConnection, GscCorrelation, GscOauthStart, GscSync } from "./contract";
import { client, params, settle } from "./transport";

/** Starts consent. Read-only scope is fixed server-side (FR-GSC-01a); needs a fresh step-up (401 step_up_required). */
export async function startGscOauth(projectId: string, propertyUrl: string): Promise<ApiResult<GscOauthStart>> {
  return settle((await client()).POST("/v1/integrations/gsc/oauth/start", { body: { project_id: projectId, property_url: propertyUrl } }));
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
