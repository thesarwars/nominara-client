import type { GeoAlignment } from "@/lib/api/pending";

export type AlignmentRecommendation = GeoAlignment["recommendations"][number];

/**
 * FR-GEO-UI-03: a concept recommendation is only as good as its evidence. One that arrives without
 * corpus prevalence or without a snippet carrying a source URL is dropped rather than shown as
 * generic advice. Structure and JSON-LD recommendations carry a rule or template instead of a
 * concept, so they are not concept claims and pass through.
 */
export function renderableRecommendations(recs: AlignmentRecommendation[]): AlignmentRecommendation[] {
  return recs.filter((r) => r.kind !== "semantic_node" || (typeof r.corpus_doc_ratio === "number" && Number.isFinite(r.corpus_doc_ratio) && (r.evidence ?? []).some((e) => e.snippet.trim() !== "" && e.url.trim() !== "")));
}
