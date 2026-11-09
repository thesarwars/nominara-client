"use server";

import type { ApiResult, GeoAlignment, GeoAlignmentOpened, GeoAlignmentPatch } from "./contract";
import type { GeoAnalysis } from "./pending";
import type { GeoSlug } from "./contract";
import { client, idempotencyKey, params, settle } from "./transport";

/** One analysis in full (FR-GEO-UI-01). 0 credits, unmetered (FR-GEO-03). */
export async function getGeoAnalysis(projectId: string, slug: GeoSlug): Promise<ApiResult<GeoAnalysis>> {
  // The generated type leaves `detail` as `{ slug }`; the per-analysis detail union stays declared in pending.ts until the contract types it.
  return settle((await client()).GET("/v1/projects/{id}/geo-insights/{analysis}", params({ id: projectId, analysis: slug }))) as Promise<ApiResult<GeoAnalysis>>;
}

/** Opens an alignment analysis for one URL against one prompt cluster. Answers 202 `pending`: poll `getAlignment`. 0 credits, unlimited. */
export async function openAlignment(projectId: string, targetUrl: string, promptClusterId: string): Promise<ApiResult<GeoAlignmentOpened>> {
  return settle(
    (await client()).POST("/v1/geo/alignment", {
      body: { project_id: projectId, target_url: targetUrl, prompt_cluster_id: promptClusterId },
      headers: { "Idempotency-Key": idempotencyKey("geo-alignment") },
    }),
  );
}

export async function getAlignment(id: string): Promise<ApiResult<GeoAlignment>> {
  return settle((await client()).GET("/v1/geo/alignment/{id}", params({ id })));
}

/** Stores a draft for the debounced, in-database recompute (≤ 200 ms p95 to answer, 0 credits). `draft_status` says when the figures are final. */
export async function recomputeAlignment(id: string, draft: string): Promise<ApiResult<GeoAlignment>> {
  return settle((await client()).PATCH("/v1/geo/alignment/{id}", { ...params({ id }), body: { draft_content_md: draft } }));
}

/** An immutable, copy-ready patch cut from the measured draft, with its preconditions. There is no deploy control. */
export async function createAlignmentPatch(id: string): Promise<ApiResult<GeoAlignmentPatch>> {
  return settle((await client()).POST("/v1/geo/alignment/{id}/patch", { ...params({ id }), body: {}, headers: { "Idempotency-Key": idempotencyKey("geo-alignment-patch") } }));
}
