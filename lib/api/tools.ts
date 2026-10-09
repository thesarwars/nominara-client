"use server";

import type { ApiResult, CommandParse, CreateProjectResult } from "./contract";
import type { CompareResult, ToolRun, ToolRunDetail } from "./pending";
import { client, idempotencyKey, pending, settle } from "./transport";

/** The shared timeline (FR-TL-06). Reading is 0 credits, always. */
export async function listToolRuns(q: { tool_key?: string; brand?: string; pinned?: boolean } = {}): Promise<ApiResult<ToolRun[]>> {
  const p = new URLSearchParams();
  if (q.tool_key) p.set("tool_key", q.tool_key);
  if (q.brand) p.set("brand", q.brand);
  if (q.pinned) p.set("pinned", "true");
  return pending<ToolRun[]>("GET", `/tools/runs${p.size ? `?${p}` : ""}`);
}

/** Re-opening reads the stored snapshot only — never re-captures, never costs a credit (FR-SCAN-01e). */
export async function getToolRun(id: string): Promise<ApiResult<ToolRunDetail>> {
  return pending<ToolRunDetail>("GET", `/tools/runs/${id}`);
}

export async function pinToolRun(id: string, pinned: boolean): Promise<ApiResult<ToolRun>> {
  return pending<ToolRun>("PATCH", `/tools/runs/${id}`, { pinned });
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

export async function convertRun(id: string, body: { name: string; root_url: string; competitors: string[]; prompts: string[] }): Promise<ApiResult<CreateProjectResult & { tool_run_id: string; carried_prompts: string[]; tracking_cost: number }>> {
  return pending("POST", `/tools/runs/${id}/convert`, body, { "Idempotency-Key": idempotencyKey("convert") });
}

/** Only reached when the local grammar cannot resolve the input (FR-CMD-02). */
export async function parseCommand(text: string): Promise<ApiResult<CommandParse>> {
  return settle((await client()).POST("/v1/command/parse", { body: { query: text } }));
}
