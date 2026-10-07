"use server";

import type { ApiResult } from "./contract";
import type { GeoAlignment, GeoAnalysis, GeoPatch, GeoSlug } from "./pending";
import { pending } from "./transport";

/** One analysis in full (FR-GEO-UI-01). 0 credits, unmetered (FR-GEO-03). */
export async function getGeoAnalysis(projectId: string, slug: GeoSlug): Promise<ApiResult<GeoAnalysis>> {
  return pending<GeoAnalysis>("GET", `/projects/${projectId}/geo-insights/${slug}`);
}

/** Opens an alignment analysis for one URL. 0 credits, unlimited. */
export async function openAlignment(projectId: string, targetUrl: string): Promise<ApiResult<GeoAlignment>> {
  return pending<GeoAlignment>("POST", `/geo/alignment`, { project_id: projectId, target_url: targetUrl });
}

export async function getAlignment(id: string): Promise<ApiResult<GeoAlignment>> {
  return pending<GeoAlignment>("GET", `/geo/alignment/${id}`);
}

/** Tests a draft: an in-database recompute, ≤ 200 ms p95, 0 credits (FR-GEO-UI-05). */
export async function recomputeAlignment(id: string, draft: string): Promise<ApiResult<GeoAlignment>> {
  return pending<GeoAlignment>("PATCH", `/geo/alignment/${id}`, { draft_content_md: draft });
}

/** An immutable, copy-ready patch with a precondition hash. There is no deploy control. */
export async function createAlignmentPatch(id: string): Promise<ApiResult<GeoPatch>> {
  return pending<GeoPatch>("POST", `/geo/alignment/${id}/patch`, {});
}
