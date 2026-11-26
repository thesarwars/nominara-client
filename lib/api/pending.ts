/**
 * Endpoints that api-specification.md documents but nominara-api does not serve yet, so they are
 * absent from @nominara/client. Shapes are transcribed from the spec and page-inventory. When an
 * endpoint lands, delete its type here and derive it in contract.ts instead.
 * The alignment session (POST /geo/alignment, GET|PATCH /geo/alignment/{id}, POST …/patch) landed with STORY-192 and is served by the typed client.
 *
 * Schema Builder Save (POST /tools/schema-builder) and Compare Runs landed with STORY-083 and STORY-084 and are served by the typed client.
 *
 * The tool-run timeline (GET /tools/runs, GET|PATCH /tools/runs/{id}, POST /tools/runs/{id}/convert) landed with
 * STORY-078 and is served by the typed client; lib/api/tool-runs.ts maps it to the view types below.
 *
 * The pre-creation URL fingerprint (POST /projects/fingerprint) landed with STORY-195 and is served by the typed client (Fingerprint in contract.ts).
 *
 * Still absent from @nominara/client (settings.ts calls them through pending()):
 *   GET     /agency/domains
 *   POST    /agency/domains
 *   POST    /agency/domains/{id}/verify
 *   DELETE  /agency/domains/{id}
 */

import type { AuxAudit, AuxFinding, GeoAction, GeoAnalysisSummary, ServedTask } from "./contract";

export type Severity = "critical" | "high" | "medium" | "low";

/** The seven analyses with a slug (product-spec §16). A8 has none and is never shown. */

export interface GeoEvidenceSnippet {
  domain: string;
  url: string;
  snippet: string;
}

export interface AlignmentPageRow {
  target_url: string;
  cluster_id: string;
  cluster_label: string;
  alignment: number;
  target_band: [number, number];
  percentile: number;
  coverage_ratio: number;
}

/**
 * The per-analysis `detail` exactly as nominara-api builds it (api/contracts/analytics/geo-insights.schema.ts: geoEntityDetailSchema,
 * geoStructureDetailSchema, geoDivergenceDetailSchema, geoTopicsDetailSchema, geoSentimentDetailSchema). The generated client types
 * `detail` as `{ slug }` only, so these are declared here until the contract types them. Each declares the fields the panels READ; the
 * API sends more (data_source, targets, clusters, ...). `parseGeoDetail` (geo-detail.ts) checks the served value against them.
 * A `null` is an absence ("not measured yet"), never a zero.
 */
export type EntityNodeKey = "wikidata" | "wikipedia" | "g2_or_capterra" | "crunchbase" | "linkedin" | "github" | "category_directory";
export type EntityNodeStatus = "unchecked" | "absent" | "thin" | "complete";

export interface EntityNode {
  node: EntityNodeKey;
  weight: number;
  status: EntityNodeStatus;
  /** 0 absent or unchecked, 0.6 thin, 1.0 complete. */
  presence: number;
  url: string | null;
  missing_fields: string[];
  in_brand_sameas: boolean;
  /** The profile exists but the brand's own structured data does not link to it. */
  link_gap: boolean;
  fix_path: string | null;
}

export interface GeoEntityDetail {
  slug: "entity";
  nodes: EntityNode[];
  sameas_coverage: number | null;
  authority: { score: number | null; suppressed: boolean; reason: string | null };
  disambiguation: { risk: number | null; level: "low" | "medium" | "high" | "unmeasured"; name_matches: number; not_about_brand: number; unjudged: number; minimum_matches: number };
  cooccurrence: { sufficient: boolean; reason: string | null; terms: string[]; category_passages: number; entities: { name: string; is_brand: boolean; passages: number; rate: number | null }[] };
}

export type AnswerForm = "ranked_list" | "comparison_table" | "single_recommendation" | "neutral_enumeration" | "narrative";
export type PositionClass = "recommendation" | "ranked" | "neutral_list" | "also_consider" | "caveat";

export interface GeoStructureDetail {
  slug: "structure";
  forms: { form: AnswerForm; count: number }[];
  total: number;
  /** `[]` when the brand's own page was not crawled: `template` / `rationale` then carry the reason. Never an inferred gap. */
  page_forms: string[];
  /** `[]` (not zeros) when the brand was in no answer; `prior` is null when the prior window held no brand answer. */
  position: { cls: PositionClass; share: number; prior: number | null }[];
  template: string | null;
  rationale: string | null;
}

export interface GeoDivergenceDetail {
  slug: "divergence";
  /** null when no prompt qualified: not measured, which is not agreement. */
  project_divergence: number | null;
  qualifying_prompts: number;
  prompts: {
    prompt_id: string;
    divergence: number;
    stability_score: number;
    winning_engine: string;
    losing_engine: string;
    /** The winner's citation domains absent from the loser's, by context_weight desc. */
    missing_domains: { domain: string; context_weight: number }[];
  }[];
  affinity: { engine: string; answers: number; source_classes: { source_class: string; share: number }[] }[];
}

export interface GeoTopicAuthority {
  entity_type: "brand" | "competitor";
  entity_label: string;
  sov: number;
  presence_rate: number;
  authority: number;
}

export interface GeoTopicsDetail {
  slug: "topics";
  topics: {
    cluster_id: string;
    label: string;
    answers: number;
    commercial_intent: number;
    owner: GeoTopicAuthority;
    brand_authority: number;
    authorities: GeoTopicAuthority[];
    /** null when no alignment was measured for the topic: not a zero, and the topic is not recommended. */
    achievability: number | null;
    gap_priority: number | null;
    recommended: boolean;
    not_recommended_reason: string | null;
  }[];
  gaps: { cluster_id: string; label: string; required_concepts: { phrase: string; node_type: string; corpus_doc_ratio: number }[]; structure: string | null }[];
}

export interface GeoSentimentDetail {
  slug: "sentiment";
  brand_mentions: number;
  non_positive_mentions: number;
  unattributed_mentions: number;
  mentions: {
    result_id: string;
    engine: string;
    captured_at: string;
    label: "neutral" | "negative";
    /** The sentence the verdict rests on; null when the capture's text is no longer held. */
    evidence_text: string | null;
    cues: string[];
    reason: string | null;
    citation: { slot_index: number; url: string; domain: string } | null;
  }[];
  clusters: { domain: string; mention_count: number; engine_count: number; engines: string[]; reasons: string[] }[];
  factual_error_reason: string;
  /** Optional only for a detail persisted before the trend; `negative_cell_rate` is null with no parsed answers. */
  threshold?: { cells: number; negative_cells: number; negative_cell_rate: number | null; rate_threshold: number; min_cells: number };
}

export type GeoDetail =
  // `pages` and `centroid` are demo-only and no longer read: the workbench takes its pages and topics from GET /v1/geo/alignment/targets.
  | { slug: "alignment"; pages?: AlignmentPageRow[]; centroid?: { passages: number; domains: string[] } }
  | GeoEntityDetail
  | GeoStructureDetail
  | GeoDivergenceDetail
  | GeoTopicsDetail
  | GeoSentimentDetail
  | { slug: "freshness" };

export interface GeoAnalysis {
  summary: GeoAnalysisSummary;
  detail: GeoDetail | null;
  actions: GeoAction[];
}

export interface ToolRun {
  tool_run_id: string;
  tool_key: string;
  title: string;
  status: "completed" | "partial" | "failed" | "running" | "expired";
  credits_charged: number;
  created_at: string;
  pinned: boolean;
  /** Pending fields on the timeline row: the brand searched and the normalised input key Compare Runs matches on. */
  brand?: string | null;
  input_key?: string;
  /** Set when retention removed the stored result; the row keeps its headline figures (STORY-078). */
  expired?: { removed_at: string; summary: string } | null;
  headline?: { sov_estimate: number | null; citation_count: number | null; aux_score: number | null; entities_found: number | null; pages_scanned: number | null } | null;
}

/** A copy-ready patch (integrations-and-sharing §1, aux-and-geo-analysis §5). */
export interface Patch {
  patch_id: string;
  kind: "robots" | "jsonld" | "markdown" | "html_fragment" | "llms_txt";
  target: string;
  content: string;
  content_before_hash: string;
  /** Whether the live page still matches the hash the patch was produced against. Null = not re-checked. */
  page_matches: boolean | null;
  requires_human_review: boolean;
  review_reason: string | null;
  explanation: string;
}

/** Read from the generated client (GET /v1/projects/{id}/tasks), so a status the API adds cannot be forgotten here again. */
export type TaskStatus = ServedTask["status"];
/** Why a task sits in_review (STORY-055): `pending` while the check runs, `unverified` with a `reason` once it did not pass. A passed check makes the task done, so a verified task has no review. */
export type TaskReview = NonNullable<ServedTask["review"]>;

/** An action-plan task (page-inventory §11). There is no ordering field — order is by impact. */
export interface Task {
  task_id: string;
  project_id: string;
  short_ref: string;
  title: string;
  status: TaskStatus;
  /** Null = the API did not rate it. Shown as "Unrated", never defaulted to a level. */
  severity: Severity | null;
  kind: "content" | "technical" | "authority" | "monitoring";
  impact_score: number;
  effort: "XS" | "S" | "M" | "L" | "XL" | null;
  rule_code: string | null;
  /** The analytic record that generated it (FR-AP-UI-02). The served row names the kind only, so `href` is null in api mode. */
  source: { type: "aux" | "source" | "displacement" | "content" | "manual" | "aux_finding" | "source_gap" | "sentiment" | "rendering" | "geo" | "visibility_drop" | "stale_content" | "result"; label: string; href: string | null };
  affects_engines: string[];
  assignee: string | null;
  goal_id: string | null;
  due_date: string | null;
  created_at: string;
  completed_at: string | null;
  /** Served by the API: true when the task can be completed with a URL (it has a source domain). Decides whether the post-URL form is offered. */
  seeding: boolean;
  /** Null unless the task is in_review. */
  review: TaskReview | null;
  /** Measured at +14 d after completion — observational (FR-AP-UI-05). */
  measured: { delta: number; confidence: "low" | "medium" | "high"; window_days: number; caveat: string } | null;
  dismissed: { reason: string; resurfaces_at: string | null } | null;
  patch: Patch | null;
  /** The playbook an authority task carries (the slug the sources playbook is opened by); null on every other task. */
  playbook_slug: string | null;
  /** The evidence record the task came from, as served: its kind and bare id. Null = none (a manual task). */
  evidence?: { kind: "finding" | "displacement" | "geo_analysis" | "source_gap"; id: string } | null;
}

/** AUX Health (page-inventory §10, aux-and-geo-analysis §2–§5). */
export type AuxCategory = "crawler_access" | "structured_data" | "context_fitness" | "render_mode" | "entity_clarity" | "freshness";



/**
 * What the AUX Health screen shows that GET /aux-audits and GET /aux-findings do not serve. Optional,
 * so the screen renders nothing in their place when the API omits them (nothing is fabricated); only
 * the demo backend fills them. Delete a member when the API serves it.
 */
export interface AuxAuditExtras {
  /** The manual re-audit price for this project's page count. The re-audit control is disabled without it. */
  manual_price?: { credits: number; pages: number };
  credits_charged?: number;
  passed?: string[];
  uncapped_score?: number | null;
  next_scheduled_at?: string | null;
}

export interface AuxFindingExtras {
  impact_score?: number;
  fix?: string;
  links?: { label: string; href: string }[];
  /** Human wording of the measured and threshold values (the served ones are numbers). */
  measured_text?: string;
  threshold_text?: string;
  resurfaces_at?: string | null;
}

/** The served rows plus the optional members the API does not serve (see the Extras interfaces above). */
export type AuxAuditView = AuxAudit & AuxAuditExtras;
export type AuxFindingView = AuxFinding & AuxFindingExtras;

/** An AUX finding as the tools surface (unserved, demo-allow-listed) returns it: the original rich shape, with fix and patch. The served finding is `AuxFinding` in contract.ts. */
export interface ToolAuxFinding {
  finding_id: string;
  rule_code: string;
  title: string;
  category: AuxCategory;
  severity: Severity;
  /** Lifecycle §3. `resolved` is set only by a later audit; no client can set it. */
  status: "open" | "acknowledged" | "in_progress" | "resolved" | "regressed" | "wont_fix" | "stale";
  /** The AI consequence leads; the rule code follows (FR-TL-00 test 2). */
  consequence: string;
  url: string;
  selector: string | null;
  affected_pages: number;
  measured: string;
  threshold: string;
  evidence: string;
  fix: string;
  impact_score: number;
  auto_fixable: boolean;
  patch: Patch | null;
  links: { label: string; href: string }[];
  /** The rendering attribute this finding suppresses (FR-AX-UI-03 ↔ D4). */
  rendering?: "price" | "rating";
  first_detected_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  wont_fix: { reason: string; resurfaces_at: string } | null;
  task_id: string | null;
}

/** GET /tasks/{id}/events — the task timeline, comments included. */
export interface TaskEvent {
  event_id: string;
  kind: "created" | "status" | "assigned" | "goal" | "due" | "comment" | "completed" | "measured" | "verification_submitted" | "verification_failed";
  actor: string;
  /** The acting user's id when the event carries one, so the UI can resolve the member's name. */
  actor_id?: string | null;
  at: string;
  text: string;
}

/** A workspace member with the display fields the contract row lacks (pending: `name`, `email`). */
export interface MemberRow {
  id: string;
  user_id: string;
  role: "owner" | "admin" | "manager" | "analyst" | "viewer";
  project_scope: string[] | null;
  status: "active" | "suspended" | "removed";
  joined_at: string;
  last_active_at: string | null;
  name: string;
  email: string;
}

/** Reports, sharing and themes (page-inventory §13, integrations-and-sharing §2–§5). */
export type { ReportSection } from "./contract";


/** Tools (page-inventory §14, api-specification §3 Tools, §9). Results are never scored into a project. */
export interface ScanEngineResult {
  engine: string;
  status: "ok" | "failed";
  error: string | null;
  cache_layer: "live" | "l1" | "l2" | null;
  captured_at: string | null;
  latency_ms: number | null;
  brand_present: boolean | null;
  rank_position: number | null;
  sov: number | null;
  sentiment: { label: "positive" | "neutral" | "negative"; score: number } | null;
  /** `domain` / `is_owned` are null when the engine returned a redirect wrapper whose real host is unknown: not foreign, not owned. */
  citations: { slot: number; domain: string | null; is_owned: boolean | null }[];
  excerpt: string | null;
  /** How old the answer is when it came from cache, from the stored capture time. 0 for a live capture. */
  age_ms?: number;
}

export interface ScanAggregate {
  sov_estimate: number | null;
  citation_count: number | null;
  owned_citation_count: number | null;
  sentiment_label: "positive" | "neutral" | "negative" | null;
  brand_present: boolean | null;
  best_rank: number | null;
  top_domains: string[];
  engines_succeeded: string[];
  engines_failed: string[];
}

export interface ConvertPrefill {
  project_name: string;
  root_url: string | null;
  prompts: string[];
  competitors: string[];
  /** Engines that answered the run (STORY-095 AC13): display only - the create request rejects `engines`; the project's engines come from its plan. */
  engines?: string[];
}

export interface FinderEntity {
  name: string;
  span: { char_start: number; char_end: number };
  excerpt: string;
  cited_domain: string | null;
  source_status: "cited" | "no_source_cited";
}

export type ToolResult =
  | { tool_key: "visibility_scan"; brand: string; url: string | null; query: string; engines: ScanEngineResult[]; aggregate: ScanAggregate; duration_ms: number; prefill: ConvertPrefill }
  // STORY-080: the stored `result_json` of a Prompt Research run (contracts/tools/prompt-research.schema.ts). Discover stores nothing.
  // Brand-agnostic by construction: no field names, flags or highlights any brand.
  | { tool_key: "prompt_research"; mode: "keep"; prompts: string[]; kept_count: number; credits_per_prompt: number; prefill: ConvertPrefill }
  | {
      tool_key: "prompt_research";
      mode: "run";
      prompts: string[];
      answers: { asked: number; answered: number; failed: number };
      entities: { name: string; answers_named: number; share_of_answer: number }[];
      also_mentioned: { name: string; answers_named: number }[];
      also_mentioned_threshold: number;
      domains: { domain: string; citations: number; answers_cited: number }[];
      engines: { engine: string; answered: number; failed: number }[];
      engine_failures: { engine: string; prompt_index: number | null; code: string; reason: string }[];
      estimated: true;
      prefill: ConvertPrefill;
    }
  // STORY-081: the stored `result_json` of a Competitor Finder run (contracts/tools/competitor-finder.schema.ts; the typed client publishes `result` as an open record).
  // Every row was built from a detected span; `cited_domain` is null (and `source_status` "no_source_cited") when the answer cited no website for it.
  // `answers` is not part of the finder's stored shape; it is read only when a result carries one, to explain a partial run.
  | { tool_key: "competitor_finder"; schema_version: 1; scope: { engine: string; query: string; captured_at: string; statement: string }; entities: FinderEntity[]; competitors: string[]; answers?: { asked: number; answered: number; failed: number }; prefill: ConvertPrefill }
  // STORY-082: the stored `result_json` of an AUX Audit tool run (contracts/tools/aux-audit.schema.ts; the typed client publishes `result` as an open record).
  | ({ tool_key: "aux_audit"; prefill: ConvertPrefill } & AuxToolResult)
  // STORY-083: the stored `result_json` of a Schema Builder Save (contracts/tools/schema-builder.schema.ts): findings only, never markup. The consequence is the API's, from its rule catalog.
  | { tool_key: "schema_builder"; schema_version: 1; mode: "build" | "check"; entity_type: string | null; vocab_version: string; findings: StoredSchemaFinding[] }
  // STORY-083 AC5: a URL-mode run (contracts/tools/schema-builder-url.schema.ts). `pending` is stored while the run is running and states nothing about the page.
  | ({ tool_key: "schema_builder" } & SchemaUrlResult);

/** Why a URL-mode page could not be read: short codes, never the underlying error. */
export type SchemaUrlUnreachableReason = "refused" | "unreachable" | "http_error" | "not_html";

/** The stored `result_json` of a URL-mode Schema Builder run. */
export type SchemaUrlResult =
  | { schema_version: 1; source: "url"; state: "pending" }
  | {
      schema_version: 1;
      source: "url";
      state: "checked";
      mode: "check";
      entity_type: null;
      vocab_version: string;
      /** Structured-data rules that RAN on the page. 0 is possible and is not "no findings". */
      rules_evaluated: number;
      /** The page was cut at the response size cap: JSON-LD past the cut was never seen. */
      page_truncated: boolean;
      findings: StoredSchemaFinding[];
      /** Findings left out to fit the cap. */
      findings_omitted: number;
    }
  | { schema_version: 1; source: "url"; state: "unreachable"; reason: SchemaUrlUnreachableReason };

/** One AI agent, in terms of what robots.txt lets it do. `unknown` when robots.txt could not be read: never "allowed" by default. */
export interface AuxAgentAccess {
  agent: string;
  access: "allowed" | "blocked" | "unknown";
  meaning: string;
}

export interface AuxSiteFilesAccess {
  summary: string;
  agents: AuxAgentAccess[];
  files: { file: "robots.txt" | "llms.txt" | "sitemap"; state: "present" | "absent" | "unreachable"; meaning: string }[];
  checked_at: string;
}

/** A copy-ready patch as the tool returns it: free, and already part of the diagnosis. */
export interface AuxToolPatch {
  kind: "markdown" | "html_fragment" | "jsonld" | "robots";
  target_url: string;
  content_after: string;
  unified_diff: string | null;
  explanation: string | null;
  derivation: string | null;
  requires_human_review: boolean;
  review_reason: string | null;
  risk_flags: string[];
  preconditions: { kind: "file_hash" | "page_hash" | "file_absent"; value: string | null }[];
  free: true;
  credits_charged: 0;
}

export interface AuxToolFinding {
  /** The AI consequence leads; the rule is secondary text (the in-project renderer's order). */
  consequence: string | null;
  title: string;
  rule_code: string;
  category: AuxCategory | null;
  severity: Severity | "info";
  url: string | null;
  affected_pages: number;
  measured_value: number | null;
  threshold_value: number | null;
  evidence: Record<string, unknown>;
  auto_fixable: boolean;
  requires_human_review: boolean;
  patch: AuxToolPatch | null;
}

export interface AuxExcludedRule {
  rule_code: string;
  title: string;
  category: AuxCategory;
  weight_points: number;
  reason: string;
}

export interface AuxToolResult {
  schema_version: 1;
  mode: "site_files" | "full";
  url: string;
  host: string;
  domain_verified: boolean;
  scope: "public_surface" | "key_pages";
  site_files: AuxSiteFilesAccess;
  audit: {
    /** `value` null = no page was judged (not measured), never 0. */
    score: { value: number | null; partial: boolean; label: string; excluded_weight_points: number; unmeasured_categories: AuxCategory[]; capped: boolean };
    excluded_rules: AuxExcludedRule[];
    scope_note: string | null;
    findings: AuxToolFinding[];
    findings_total: number;
    findings_omitted: number;
    patches_included: number;
    pages: { requested: number; raw_fetched: number; rendered_fetched: number; judged: number; unreachable: { url: string; failures: { stage: string; reason: string; http_status: number | null }[] }[] };
    charge: { credits: number; band_label: string; site_files_included: true; patches_credits: 0 };
  } | null;
}

/** One finding of a saved Schema Builder run (contracts/tools/schema-builder.schema.ts). The consequence leads; the rule code is a reference. */
export interface StoredSchemaFinding {
  consequence: string;
  title: string;
  rule_code: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  position: { line: number; column: number } | null;
  field: string | null;
}

export interface ToolRunDetail extends ToolRun {
  engines: string[];
  /** The engines the API recorded as not delivering; absent on a hand-built view. */
  engines_failed?: string[];
  /** The API's own reason a run did not deliver (e.g. no_entities_named); null on a run that delivered. */
  error_code?: string | null;
  /** Verbatim notes: what the tool did and did not check (FR-TL-08). */
  notes: string[];
  expires_at: string;
  converted_project_id: string | null;
  /** Set when retention removed the snapshot: the summary replaces the result (the run's row stays on the timeline). */
  expired?: { removed_at: string; summary: string } | null;
  result: ToolResult;
  /** True while the run is stored but its result is not yet (a running run, `result` null, not expired): shown as pending, never cast. */
  settling?: boolean;
  /** True for a finished (failed/partial/completed) run that has no stored result: render it from the run's own fields, never `result`. */
  noResult?: boolean;
}

export interface CustomDomain {
  id: string;
  hostname: string;
  status: "pending" | "active" | "failed";
  cert_status: "pending" | "issuing" | "issued";
  records: { type: "CNAME" | "TXT"; name: string; value: string }[];
  dns_verified_at: string | null;
}
