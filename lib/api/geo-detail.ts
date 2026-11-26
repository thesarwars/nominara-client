/**
 * Checks a served GEO `detail` against the shape the panels read (the API's own shapes, declared in pending.ts) before it reaches them.
 * The generated client types `detail` as `{ slug }` only, so nothing else stands between a drifted payload and a render. A value that
 * does not match returns null: the page then shows the summary and the withheld note instead of throwing in a panel.
 * Not a "use server" module (those may only export async functions), so it can be shared by lib/api/geo.ts, the tests and the demo.
 */
import type { EntityNodeKey, GeoDetail } from "./pending";

export const ENTITY_NODE_LABEL: Record<EntityNodeKey, string> = {
  wikidata: "Wikidata",
  wikipedia: "Wikipedia",
  g2_or_capterra: "G2 / Capterra",
  crunchbase: "Crunchbase",
  linkedin: "LinkedIn",
  github: "GitHub",
  category_directory: "Category directory",
};

type O = Record<string, unknown>;
const obj = (v: unknown): v is O => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === "string";
const bool = (v: unknown): v is boolean => typeof v === "boolean";
const orNull = <T>(f: (v: unknown) => v is T) => (v: unknown): v is T | null => v === null || f(v);
const arr =
  <T>(f: (v: unknown) => v is T) =>
  (v: unknown): v is T[] =>
    Array.isArray(v) && v.every(f);
const oneOf =
  <T extends string>(...allowed: T[]) =>
  (v: unknown): v is T =>
    typeof v === "string" && (allowed as string[]).includes(v);
/** Every named field of `o` passes its check. Fields absent from `fields` are not read, so they are not checked. */
const shape = (fields: Record<string, (v: unknown) => boolean>) => (v: unknown): v is O => obj(v) && Object.entries(fields).every(([k, f]) => f(v[k]));

const FORM = oneOf("ranked_list", "comparison_table", "single_recommendation", "neutral_enumeration", "narrative");
const POSITION = oneOf("recommendation", "ranked", "neutral_list", "also_consider", "caveat");
const authority = shape({ entity_type: oneOf("brand", "competitor"), entity_label: str, sov: num, presence_rate: num, authority: num });

const CHECKS: Record<string, (v: unknown) => boolean> = {
  entity: shape({
    nodes: arr(
      shape({
        node: oneOf("wikidata", "wikipedia", "g2_or_capterra", "crunchbase", "linkedin", "github", "category_directory"),
        weight: num,
        status: oneOf("unchecked", "absent", "thin", "complete"),
        presence: num,
        url: orNull(str),
        missing_fields: arr(str),
        in_brand_sameas: bool,
        link_gap: bool,
        fix_path: orNull(str),
      }),
    ),
    sameas_coverage: orNull(num),
    authority: shape({ score: orNull(num), suppressed: bool, reason: orNull(str) }),
    disambiguation: shape({ risk: orNull(num), level: oneOf("low", "medium", "high", "unmeasured"), name_matches: num, not_about_brand: num, unjudged: num, minimum_matches: num }),
    cooccurrence: shape({
      sufficient: bool,
      reason: orNull(str),
      terms: arr(str),
      category_passages: num,
      entities: arr(shape({ name: str, is_brand: bool, passages: num, rate: orNull(num) })),
    }),
  }),
  structure: shape({
    forms: arr(shape({ form: FORM, count: num })),
    total: num,
    page_forms: arr(str),
    position: arr(shape({ cls: POSITION, share: num, prior: orNull(num) })),
    template: orNull(str),
    rationale: orNull(str),
  }),
  divergence: shape({
    project_divergence: orNull(num),
    qualifying_prompts: num,
    prompts: arr(
      shape({
        prompt_id: str,
        divergence: num,
        stability_score: num,
        winning_engine: str,
        losing_engine: str,
        missing_domains: arr(shape({ domain: str, context_weight: num })),
      }),
    ),
    affinity: arr(shape({ engine: str, answers: num, source_classes: arr(shape({ source_class: str, share: num })) })),
  }),
  topics: shape({
    topics: arr(
      shape({
        cluster_id: str,
        label: str,
        answers: num,
        commercial_intent: num,
        owner: authority,
        brand_authority: num,
        authorities: arr(authority),
        achievability: orNull(num),
        gap_priority: orNull(num),
        recommended: bool,
        not_recommended_reason: orNull(str),
      }),
    ),
    gaps: arr(shape({ cluster_id: str, label: str, required_concepts: arr(shape({ phrase: str, node_type: str, corpus_doc_ratio: num })), structure: orNull(str) })),
  }),
  sentiment: shape({
    brand_mentions: num,
    non_positive_mentions: num,
    unattributed_mentions: num,
    mentions: arr(
      shape({
        result_id: str,
        engine: str,
        captured_at: str,
        label: oneOf("neutral", "negative"),
        evidence_text: orNull(str),
        cues: arr(str),
        reason: orNull(str),
        citation: (v) => v === null || shape({ slot_index: num, url: str, domain: str })(v),
      }),
    ),
    clusters: arr(shape({ domain: str, mention_count: num, engine_count: num, engines: arr(str), reasons: arr(str) })),
    factual_error_reason: str,
    // Absent on a detail persisted before the trend; when present it must be whole, because the panel reads the rate and its floor.
    threshold: (v) => v === undefined || shape({ cells: num, negative_cells: num, negative_cell_rate: orNull(num), rate_threshold: num, min_cells: num })(v),
  }),
};

/** The detail as served, or null when it is absent or is not the shape the panels read. Alignment is handled by the caller. */
export function parseGeoDetail(raw: unknown): GeoDetail | null {
  if (!obj(raw) || !str(raw.slug)) return null;
  if (raw.slug === "freshness") return { slug: "freshness" };
  const check = CHECKS[raw.slug];
  return check && check(raw) ? (raw as unknown as GeoDetail) : null;
}
