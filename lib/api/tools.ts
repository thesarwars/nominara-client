"use server";

import type { ApiResult, ApiToolRun, SchemaBuilderUrlAccepted, ComparableRuns, CompareRunsResult, AuxAuditToolAccepted, AuxAuditToolEstimate, CompetitorFinderAccepted, ApiToolRunDetail, CommandParse, ConvertToolRunBody, ConvertToolRunResult, SchemaBuilderBody, SchemaBuilderSaved, PromptResearchAccepted, PromptResearchDiscover, PromptResearchEstimate, PromptResearchKeep, VisibilityScanEstimate, ToolCatalog } from "./contract";
import type { ToolRun, ToolRunDetail } from "./pending";
import { toolRunDetailView, toolRunView } from "./tool-runs";
import { client, idempotencyKey, params, settle } from "./transport";

type ToolKey = ApiToolRun["tool_key"];

const newKey = (prefix: string) => idempotencyKey(prefix);
/** The two guard headers of a charged call. The generated header types list only Idempotency-Key, so the confirmed figure is added past them. */
const confirmed = (key: string, credits: number) => ({ "Idempotency-Key": key, "X-Nominara-Confirmed-Credits": String(credits) }) as { "Idempotency-Key": string };

function mapData<A, B>(r: ApiResult<A>, f: (a: A) => B): ApiResult<B> {
  return r.ok ? { ...r, data: f(r.data) } : r;
}

/** The tool catalog for the caller's plan (FR-DASH-08): which tools are enabled, and for a disabled one the plan that unlocks it. Free; no audit row. */
export async function listTools(): Promise<ApiResult<ToolCatalog>> {
  return settle((await client()).GET("/v1/tools"));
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

/** The free paired estimate for what is selected (NFR-API-11): recomputed per selection, the figure the control restates and the execute call echoes. */
export async function estimatePromptResearch(mode: "keep" | "run", promptCount: number): Promise<ApiResult<PromptResearchEstimate>> {
  return settle((await client()).GET("/v1/tools/prompt-research/estimate", { params: { query: { mode, prompt_count: promptCount } } }));
}

/** Discover is free and stores nothing: the candidates live on the screen until they are kept or discarded. */
export async function discoverPrompts(topic: string, brand: string | null, idempotencyKey: string = newKey("pr-discover")): Promise<ApiResult<PromptResearchDiscover>> {
  const body = { topic, ...(brand ? { brand_name: brand } : {}) };
  return settle((await client()).POST("/v1/tools/prompt-research/discover", { ...params({}), body, headers: { "Idempotency-Key": idempotencyKey } }));
}

/** Keep charges per prompt kept. `confirmedCredits` is the total the control showed; a mismatch is a 409 price_changed. */
export async function keepPrompts(prompts: string[], subject: { topic?: string; brand?: string | null }, confirmedCredits: number, idempotencyKey: string = newKey("pr-keep")): Promise<ApiResult<PromptResearchKeep>> {
  const body = { prompts, ...(subject.topic ? { topic: subject.topic } : {}), ...(subject.brand ? { brand_name: subject.brand } : {}) };
  return settle((await client()).POST("/v1/tools/prompt-research/keep", { ...params({}), body, headers: confirmed(idempotencyKey, confirmedCredits) }));
}

/** The run is accepted (202) and answered by the worker; the result is read from the stored run (getToolRun), free, any time. */
export async function startPromptResearch(promptTexts: string[], confirmedCredits: number, idempotencyKey: string = newKey("pr-run")): Promise<ApiResult<PromptResearchAccepted>> {
  return settle((await client()).POST("/v1/tools/prompt-research/run", { ...params({}), body: { prompt_texts: promptTexts }, headers: confirmed(idempotencyKey, confirmedCredits) }));
}

/** The run is accepted (202) and answered by the worker; the result is read from the stored run (getToolRun), free, any time. */
export async function findCompetitors(url: string, confirmedCredits: number, idempotencyKey: string = newKey("finder")): Promise<ApiResult<CompetitorFinderAccepted>> {
  return settle((await client()).POST("/v1/tools/competitor-finder", { ...params({}), body: { url }, headers: confirmed(idempotencyKey, confirmedCredits) }));
}

/** The free paired estimate for the full audit (FR-TL-03): recomputed from the page count, never from the domain's verification. Free-plan workspaces get 403 feature_not_in_plan. */
export async function estimateAuxAudit(pages: number | null): Promise<ApiResult<AuxAuditToolEstimate>> {
  return settle((await client()).GET("/v1/tools/aux-audit/estimate", { params: { query: pages === null ? {} : { pages } } }));
}

/**
 * Site files (free, cached per host, every tier) or the full audit (priced per page band; `confirmedCredits` is the estimate's figure). Accepted 202 and
 * answered by the worker; the result is read from the stored run (getToolRun). Both modes carry the confirmed figure: 0 for site files.
 */
export async function auditSite(mode: "site_files" | "full", url: string, confirmedCredits: number, pages: number | null = null, idempotencyKey: string = newKey("aux-tool")): Promise<ApiResult<AuxAuditToolAccepted>> {
  const body = mode === "site_files" ? ({ mode, url } as const) : ({ mode, url, ...(pages === null ? {} : { pages }) } as const);
  return settle((await client()).POST("/v1/tools/aux-audit", { ...params({}), body, headers: confirmed(idempotencyKey, confirmedCredits) }));
}

/**
 * The explicit Save (decision 78a): the check ran in the browser, and this carries the FINDINGS only (the request type has no field for markup).
 * Free, stored on the shared timeline. `idempotencyKey` is minted by the caller per distinct save, so a retry of the same one is not stored twice.
 */
export async function saveSchemaFindings(body: SchemaBuilderBody, idempotencyKey: string = newKey("schema")): Promise<ApiResult<SchemaBuilderSaved>> {
  return settle((await client()).POST("/v1/tools/schema-builder", { ...params({}), body, headers: { "Idempotency-Key": idempotencyKey } }));
}

/**
 * URL mode (STORY-083 AC5, decision 82): Nominara fetches one page and runs the structured-data rules on it. Free, and asynchronous: 202 with a running
 * run, whose result is read with getToolRun. `idempotencyKey` is minted by the caller per distinct URL, so a retry of the same one is not stored twice.
 */
export async function startSchemaBuilderUrlCheck(url: string, idempotencyKey: string = newKey("schema-url")): Promise<ApiResult<SchemaBuilderUrlAccepted>> {
  return settle((await client()).POST("/v1/tools/schema-builder/url", { ...params({}), body: { url }, headers: { "Idempotency-Key": idempotencyKey } }));
}

/** The runs this one can be compared with (FR-TL-05c): same workspace, tool and normalised input, completed or partial, unexpired. A free read. */
export async function comparableRuns(id: string): Promise<ApiResult<ComparableRuns>> {
  return settle<ComparableRuns>((await client()).GET("/v1/tools/runs/{id}/comparable", params({ id })));
}

/** Reads two stored runs and stores the comparison on the timeline. Free, and with no path to a capture; `baseId` is the earlier run. */
export async function compareRuns(baseId: string, compareId: string, idempotencyKey: string = newKey("compare")): Promise<ApiResult<CompareRunsResult>> {
  return settle<CompareRunsResult>((await client()).POST("/v1/tools/compare-runs", { ...params({}), body: { base_run_id: baseId, compare_run_id: compareId }, headers: { "Idempotency-Key": idempotencyKey } }));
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
