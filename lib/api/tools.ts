"use server";

import type { ApiResult, ApiToolRun, ApiToolRunDetail, CommandParse, ConvertToolRunBody, ConvertToolRunResult, VisibilityScanEstimate } from "./contract";
import type { CompareResult, ToolRun, ToolRunDetail } from "./pending";
import { toolRunDetailView, toolRunView } from "./tool-runs";
import { client, idempotencyKey, params, pending, settle } from "./transport";

type ToolKey = ApiToolRun["tool_key"];

function mapData<A, B>(r: ApiResult<A>, f: (a: A) => B): ApiResult<B> {
  return r.ok ? { ...r, data: f(r.data) } : r;
}

/** The shared timeline (FR-TL-06). Reading is 0 credits, always. */
export async function listToolRuns(q: { tool_key?: string; brand?: string; pinned?: boolean } = {}): Promise<ApiResult<ToolRun[]>> {
  const query = { ...(q.tool_key ? { tool_key: q.tool_key as ToolKey } : {}), ...(q.brand ? { brand: q.brand } : {}), ...(q.pinned ? { pinned: "true" as const } : {}) };
  return mapData(await settle<ApiToolRun[]>((await client()).GET("/v1/tools/runs", { params: { query } })), (rows) => rows.map(toolRunView));
}

/** Re-opening reads the stored snapshot only — never re-captures, never costs a credit (FR-SCAN-01e). */
export async function getToolRun(id: string): Promise<ApiResult<ToolRunDetail>> {
  return mapData(await settle<ApiToolRunDetail>((await client()).GET("/v1/tools/runs/{id}", params({ id }))), toolRunDetailView);
}

export async function pinToolRun(id: string, pinned: boolean): Promise<ApiResult<ToolRun>> {
  return mapData(await settle<ApiToolRun>((await client()).PATCH("/v1/tools/runs/{id}", { ...params({ id }), body: { pinned } })), toolRunView);
}

/** The free paired estimate (NFR-API-11): the flat price, the engines it will use (no picker), the wallet before and after. */
export async function estimateVisibilityScan(): Promise<ApiResult<VisibilityScanEstimate>> {
  return settle((await client()).GET("/v1/tools/visibility-scan/estimate"));
}

export async function discoverPrompts(topic: string, brand: string | null): Promise<ApiResult<ToolRunDetail>> {
  return pending<ToolRunDetail>("POST", "/tools/prompt-research/discover", { topic, brand }, { "Idempotency-Key": idempotencyKey("pr-discover") });
}

export async function keepPrompts(runId: string, promptIds: string[], confirmedCredits: number): Promise<ApiResult<ToolRunDetail>> {
  return pending<ToolRunDetail>("POST", "/tools/prompt-research/keep", { tool_run_id: runId, prompt_ids: promptIds }, { "Idempotency-Key": idempotencyKey("pr-keep"), "X-Nominara-Confirmed-Credits": String(confirmedCredits) });
}

export async function findCompetitors(url: string, confirmedCredits: number): Promise<ApiResult<ToolRunDetail>> {
  return pending<ToolRunDetail>("POST", "/tools/competitor-finder", { url }, { "Idempotency-Key": idempotencyKey("finder"), "X-Nominara-Confirmed-Credits": String(confirmedCredits) });
}

export async function auditSite(mode: "site_files" | "full", url: string, confirmedCredits: number): Promise<ApiResult<ToolRunDetail>> {
  return pending<ToolRunDetail>("POST", "/tools/aux-audit", { mode, url }, { "Idempotency-Key": idempotencyKey("aux-tool"), "X-Nominara-Confirmed-Credits": String(confirmedCredits) });
}

/** Check a URL already fetched by an audit in this workspace — reads the stored fetch, never re-crawls. */
export async function checkSchemaUrl(url: string): Promise<ApiResult<ToolRunDetail>> {
  return pending<ToolRunDetail>("POST", "/tools/schema-builder", { url });
}

export async function compareRuns(a: string, b: string): Promise<ApiResult<CompareResult>> {
  return pending<CompareResult>("POST", "/tools/compare-runs", { a, b });
}

/**
 * Convert a tool run into a tracking project (STORY-078). The API carries the run's own prompts and competitors, so only
 * the name and URL are sent. `idempotencyKey` is minted ONCE per user action by the caller and reused on a retry of
 * the same submit — a fresh key per attempt would defeat the header.
 */
export async function convertRun(id: string, body: ConvertToolRunBody, idempotencyKey: string): Promise<ApiResult<ConvertToolRunResult>> {
  return settle((await client()).POST("/v1/tools/runs/{id}/convert", { ...params({ id }), body, headers: { "Idempotency-Key": idempotencyKey } }));
}

/** Only reached when the local grammar cannot resolve the input (FR-CMD-02). */
export async function parseCommand(text: string): Promise<ApiResult<CommandParse>> {
  return settle((await client()).POST("/v1/command/parse", { body: { query: text } }));
}
