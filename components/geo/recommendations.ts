import type { GeoAlignmentRecommendation } from "@/lib/api/contract";

export type AlignmentRecommendation = GeoAlignmentRecommendation;

/**
 * FR-GEO-UI-03: a recommendation is only as good as its evidence, whatever its type (semantic_node,
 * structure, jsonld or any other). One without a snippet carrying a source URL is dropped, not shown as
 * generic advice. A semantic_node also needs its corpus prevalence, because that is the claim it makes.
 */
export function renderableRecommendations(recs: AlignmentRecommendation[]): AlignmentRecommendation[] {
  return recs.filter(
    (r) =>
      (r.evidence ?? []).some((e) => e.snippet.trim() !== "" && e.url.trim() !== "") &&
      ((r.kind as string) !== "semantic_node" || (typeof r.corpus_doc_ratio === "number" && Number.isFinite(r.corpus_doc_ratio))),
  );
}
