"use server";

import type { ApiResult, GeoAlignment, GeoAlignmentOpened, GeoAlignmentTargets, GeoAlignmentPatch } from "./contract";
import type { GeoAnalysis, GeoDetail } from "./pending";
import type { GeoSlug } from "./contract";
import { parseGeoDetail } from "./geo-detail";
import { client, idempotencyKey, params, settle } from "./transport";

type ServedAnalysis = { summary: GeoAnalysis["summary"]; detail?: { slug: string } | null; actions: GeoAnalysis["actions"] };

/**
 * The generated type leaves `detail` as `{ slug }`; the per-analysis shapes stay declared in pending.ts until the contract types it.
 * Every other variant is checked against the API's shape by `parseGeoDetail`; one that does not match becomes null, so the page
 * falls back to the summary rather than throwing in a panel.
 * The alignment variant is NOT passed through on trust: GeoService.detailFor serves no alignment detail (no pages, no cluster ids), so
 * what comes back is `{ slug: "alignment" }` with the page list absent, and the type says so (`pages?`) instead of a cast claiming otherwise.
 */
function detailOf(raw: ServedAnalysis["detail"]): GeoDetail | null {
  if (!raw) return null;
  if (raw.slug !== "alignment") return parseGeoDetail(raw);
  const d = raw as { pages?: unknown; centroid?: unknown };
  return Array.isArray(d.pages) && d.centroid ? (raw as GeoDetail) : { slug: "alignment" };
}

/** One analysis in full (FR-GEO-UI-01). 0 credits, unmetered (FR-GEO-03). */
export async function getGeoAnalysis(projectId: string, slug: GeoSlug): Promise<ApiResult<GeoAnalysis>> {
  const r = await settle<ServedAnalysis>((await client()).GET("/v1/projects/{id}/geo-insights/{analysis}", params({ id: projectId, analysis: slug })));
  return r.ok ? { ...r, data: { summary: r.data.summary, detail: detailOf(r.data.detail), actions: r.data.actions } } : r;
}

/** The project's pages, topic clusters and earlier sessions (0 credits). Opening a page needs one of each. */
export async function listAlignmentTargets(projectId: string): Promise<ApiResult<GeoAlignmentTargets>> {
  return settle((await client()).GET("/v1/geo/alignment/targets", params({}, { project_id: projectId })));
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
