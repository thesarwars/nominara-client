/**
 * Endpoints that api-specification.md documents but nominara-api does not serve yet, so they are
 * absent from @nominara/client. Shapes are transcribed from the spec and page-inventory. When an
 * endpoint lands, delete its type here and derive it in contract.ts instead.
 *
 *   GET   /me                                  identity · persona
 *   PATCH /me                                  persona answers (onboarding step 2)
 *   GET   /workspaces/{id}/summary             Command Center matrix (FR-DASH-01)
 *   GET   /workspaces/{id}/action-items        cross-project queue
 *   GET   /projects/{id}/geo-insights          digest with the Top Three Levers (FR-OVW-04)
 *   GET   /projects/{id}/topics                topic clusters for the filter bar
 *   GET   /projects/{id}/rendering-quality     attribute coverage (D4)
 *   GET   /trust/access-grants                 support-access banner
 *   GET   /tools/runs                          shared tools history timeline
 *   POST  /command/parse                       server-side command parse
 *   POST  /billing/checkout-session            paid plan choice at onboarding
 *
 * Not documented anywhere yet (a request to the docs repo): a pre-creation URL fingerprint for
 * onboarding step 4 (FR-ONB-04 asks for suggestions on URL blur, before a project id exists).
 */

export type Severity = "critical" | "high" | "medium" | "low";

export interface Persona {
  org_type: "in_house" | "agency" | null;
  /** How many brands the workspace will track (the spec names the question "volume" only). */
  volume: "one" | "2_5" | "6_20" | "gt_20" | null;
  focus: "ecommerce" | "technical_seo" | "corporate_pr" | "mixed" | null;
  skipped: boolean;
}

export interface Me {
  user: { user_id: string; name: string; email: string };
  /** The session token's `ws` claim — the workspace every call is scoped to. */
  active_workspace_id: string | null;
  persona: Persona | null;
  locale: string;
  timezone: string;
}

export interface ProjectSummaryRow {
  project_id: string;
  slug: string;
  name: string;
  root_domain: string;
  status: string;
  visibility_blended: number | null;
  visibility_delta_30d: number | null;
  confidence: "low" | "medium" | "high";
  measured_cells: number;
  /** projects.sparkline_30d, denormalised — never a per-project query (FR-DASH-02). */
  sparkline_30d: (number | null)[];
  aux_score_current: number | null;
  source_coverage: number | null;
  sentiment_score: number | null;
  sentiment_delta_30d: number | null;
  rendering_quality: number | null;
  rendering_delta_30d: number | null;
  best_engine: { engine_key: string; visibility_score: number } | null;
  worst_engine: { engine_key: string; visibility_score: number; delta: number | null } | null;
  open_tasks_by_severity: Record<Severity, number>;
  last_run_at: string | null;
}

export interface WorkspaceSummary {
  workspace_id: string;
  /** Engine keys the plan enables — the options of the engine filter. */
  engines: string[];
  projects_used: number;
  prompts_used: number;
  projects: ProjectSummaryRow[];
}

export interface ActionItem {
  task_id: string;
  severity: Severity;
  /** content · technical · authority · monitoring (task_generation_rules.kind). */
  kind: "content" | "technical" | "authority" | "monitoring";
  project: { project_id: string; slug: string; name: string };
  title: string;
  rule_code: string;
  impact_score: number;
  effort: "XS" | "S" | "M" | "L" | "XL";
  primary_action: { label: string; href: string } | null;
}

export interface Lever {
  rank: 1 | 2 | 3;
  headline: string;
  analysis: string;
  analysis_href: string;
  task: { task_id: string; label: string; href: string } | null;
}

export interface GeoDigest {
  /** False when no analysis has the evidence it needs; the panel then says what it needs. */
  sufficient: boolean;
  needs: string | null;
  levers: Lever[];
  /** Page-inventory §9 header and digest (pending fields on the same endpoint). */
  evidence?: { passages: number; cells: number };
  analyses?: GeoAnalysisSummary[];
}

/** The seven analyses with a slug (product-spec §16). A8 has none and is never shown. */
export type GeoSlug = "alignment" | "entity" | "structure" | "divergence" | "topics" | "sentiment" | "freshness";

export interface GeoAnalysisSummary {
  slug: GeoSlug;
  code: "A1" | "A2" | "A3" | "A4" | "A5" | "A6" | "A7";
  title: string;
  /** `insufficient`: below its stated minimum, so it renders no number (FR-GEO-UI-02). */
  status: "ready" | "low_confidence" | "insufficient" | "post_launch";
  evidence: { passages: number | null; cells: number; window_days: number };
  minimum: string;
  headline: string | null;
  score: number | null;
  /** Every analysis ends in a task or an explicit "no action needed" (FR-GEO-01). */
  verdict: "action" | "no_action" | null;
  /** The digest promotes the highest-lever analysis to the top (FR-GEO-UI-01). */
  lever_rank: number | null;
}

/** One thing to do: an auto-generated task, a task to create, or a link (playbook, AUX finding). */
export interface GeoAction {
  label: string;
  task_title: string | null;
  task_id: string | null;
  href: string | null;
  engines: string[];
}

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

export interface EntityNode {
  key: string;
  label: string;
  weight: number;
  status: "absent" | "incomplete" | "complete";
  url: string | null;
  fix: string;
}

export type GeoDetail =
  | { slug: "alignment"; pages: AlignmentPageRow[]; centroid: { passages: number; domains: string[] } }
  | {
      slug: "entity";
      score: number | null;
      nodes: EntityNode[];
      same_as: { present: number; total: number; missing: string[]; finding_href: string | null };
      disambiguation: { risk: "low" | "medium" | "high"; ratio: number };
      cooccurrence: { label: string; value: number; is_brand: boolean }[];
    }
  | {
      slug: "structure";
      forms: { form: "ranked_list" | "comparison_table" | "single_recommendation" | "neutral_enumeration" | "narrative"; count: number }[];
      total: number;
      page_forms: string[];
      position: { cls: "recommendation" | "ranked" | "neutral_list" | "also_consider" | "caveat"; share: number; prior: number | null }[];
      template: string | null;
      rationale: string | null;
    }
  | {
      slug: "divergence";
      project_divergence: number;
      qualifying_prompts: number;
      prompts: {
        prompt_id: string;
        text: string;
        divergence: number;
        outcomes: { engine: string; outcome: number }[];
        winner: string;
        loser: string;
        winner_domains: { domain: string; brand_present: boolean }[];
        loser_domains: { domain: string; brand_present: boolean }[];
      }[];
      affinity: { engine: string; classes: { source_class: string; share: number }[] }[];
    }
  | {
      slug: "topics";
      engines: string[];
      rows: { topic_id: string; label: string; intent_weight: number; cells: Record<string, number | null>; leader: { label: string; is_brand: boolean }; margin: number }[];
      gaps: { topic_id: string; label: string; gap_priority: number; achievability: number; concepts: string[]; structure: string }[];
      withheld: number;
    }
  | {
      slug: "sentiment";
      negative_cell_rate: number;
      mentions: { mention_id: string; engine: string; prompt_text: string; label: "negative" | "neutral"; span: string; cues: string[]; reason: string; citation: { domain: string; url: string } | null; factual_error: boolean }[];
      clusters: { domain: string; url: string; count: number; of_total: number; engines: string[] }[];
    }
  | { slug: "freshness" };

export interface GeoAnalysis {
  summary: GeoAnalysisSummary;
  detail: GeoDetail | null;
  actions: GeoAction[];
}

/** api-specification §8 — the alignment session. `content.source_md` is a pending field. */
export interface GeoAlignment {
  alignment_id: string;
  target_url: string;
  prompt_cluster: { cluster_id: string; label: string; prompt_count: number; engines: string[] };
  centroid: { source_passage_count: number; source_domains: string[]; built_at: string };
  alignment: { baseline: number; current: number; target_band: [number, number]; percentile_vs_cited_docs: number };
  coverage: { required_nodes: number; present_nodes: number; coverage_ratio: number };
  content: { chunks: { chunk_index: number; heading_path: string[]; token_count: number; alignment: number; weakest: boolean }[]; source_md?: string };
  recommendations: {
    id: string;
    kind: "semantic_node" | "structure" | "jsonld";
    node_type?: string;
    phrase?: string;
    structure_rule?: string;
    severity: Severity;
    corpus_doc_ratio?: number;
    present_in_content?: boolean;
    projected_gain: number;
    priority_rank: number;
    guardrail: "phrase_only" | "structure_only";
    requires_human_review?: boolean;
    warning?: string;
    rationale?: string;
    template?: string;
    evidence?: GeoEvidenceSnippet[];
  }[];
  projection: { if_all_applied: { alignment: number; coverage_ratio: number }; method: "additive_blend_estimate"; confidence: "modeled"; caveat: string };
  anti_filler_policy: { generation: "disabled"; explanation: string };
  status: "open" | "closed";
  /** Pending: true when the centroid has fewer than 8 passages; ranks below 3 are then withheld. */
  low_confidence?: boolean;
}

export interface GeoPatch {
  patch_id: string;
  target_url: string;
  kind: "markdown";
  content_md: string;
  precondition: { kind: "content_hash"; value: string };
  requires_human_review: boolean;
  review_reason: string | null;
  created_at: string;
}

export interface Topic {
  topic_id: string;
  label: string;
  prompt_count: number;
  /** Per-topic Visibility Score; null until measured. */
  visibility_score?: number | null;
  /** The entity with the highest topical authority (scoring-models §10 A5). */
  owner?: { label: string; is_brand: boolean } | null;
}

/** A displacement event (scoring-models §9, page-inventory §7). */
export interface Displacement {
  event_id: string;
  prompt_id: string;
  prompt_text: string;
  engine_key: string;
  detected_at: string;
  previous_at: string;
  impact_score: number;
  kind: "presence_lost" | "position_lost" | "class_downgrade" | "render_downgrade";
  before: { rank: number | null; position_class: string | null };
  after: { rank: number | null; position_class: string | null };
  takers: { label: string; rank: number | null; prominence: number; position_class: string }[];
  citation_gap: { url: string; held_by: string[]; note: string }[];
  concept_gap: { phrase: string; corpus_doc_ratio: number; absent_from: string }[];
  recovery_task_count: number;
  before_result_id: string;
  after_result_id: string;
  recovered_at: string | null;
}

/** Before/after of a re-parse from stored raw text — 0 credits (FR-PA-08). */
export interface ReparseDiff {
  scoring_version: string;
  changed: boolean;
  before: { brand_present: boolean | null; rank: number | null; share_of_voice: number | null; sentiment_label: string | null };
  after: { brand_present: boolean | null; rank: number | null; share_of_voice: number | null; sentiment_label: string | null };
}

export interface RenderingAttributes {
  /** `cause`: the open AUX finding that suppresses a missing attribute (FR-RQ-03, FR-AX-UI-03). Pending field. */
  attributes: { key: "price" | "rating" | "image" | "spec" | "description" | "link" | "availability"; present: boolean; cause?: { rule_code: string; title: string } | null }[];
  rich_rendering_engines: string[];
}

export interface AccessGrant {
  grant_id: string;
  scope: string;
  expires_at: string;
}

export interface ToolRun {
  tool_run_id: string;
  tool_key: string;
  title: string;
  status: "completed" | "partial" | "failed";
  credits_charged: number;
  created_at: string;
  pinned: boolean;
  /** Pending fields on the timeline row: the brand searched and the normalised input key Compare Runs matches on. */
  brand?: string | null;
  input_key?: string;
}

export interface CommandParse {
  parse_id: string;
  resolved_by: "grammar" | "model" | "cache";
  intent: string;
  cost: { credits: number };
}

export interface Fingerprint {
  category: string | null;
  verticals: string[];
  cms: string | null;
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

export type TaskStatus = "todo" | "in_progress" | "done" | "dismissed";

/** An action-plan task (page-inventory §11). There is no ordering field — order is by impact. */
export interface Task {
  task_id: string;
  project_id: string;
  short_ref: string;
  title: string;
  status: TaskStatus;
  severity: Severity;
  kind: "content" | "technical" | "authority" | "monitoring";
  impact_score: number;
  effort: "XS" | "S" | "M" | "L" | "XL";
  rule_code: string;
  /** The analytic record that generated it (FR-AP-UI-02). */
  source: { type: "aux_finding" | "displacement" | "source_gap" | "sentiment" | "rendering" | "geo" | "visibility_drop" | "stale_content" | "result" | "manual"; label: string; href: string | null };
  affects_engines: string[];
  assignee: string | null;
  goal_id: string | null;
  due_date: string | null;
  created_at: string;
  completed_at: string | null;
  /** Measured at +14 d after completion — observational (FR-AP-UI-05). */
  measured: { delta: number; confidence: "low" | "medium" | "high"; window_days: number; caveat: string } | null;
  dismissed: { reason: string; resurfaces_at: string } | null;
  patch: Patch | null;
  playbook_domain: string | null;
}

export interface Goal {
  goal_id: string;
  title: string;
  target_date: string;
  topic_id: string | null;
  metric: { label: string; start: number | null; current: number | null; target: number };
  tasks_done: number;
  tasks_total: number;
}

/** One row of the competitive panel (page-inventory §7, scoring-models §12). */
export interface CompetitorRow {
  entity_id: string | null;
  label: string;
  root_domain: string | null;
  is_brand: boolean;
  tracked: boolean;
  /** Detected-not-tracked only: appearances in the last 30 days. */
  appearances: number | null;
  blended: number | null;
  per_engine: Record<string, number | null>;
  sov: number | null;
  sentiment: number | null;
  citation_share: number | null;
  /** Share of cells where both appear and you rank higher. Null for yourself. */
  h2h_win_rate: number | null;
}

export interface CompetitorPanel {
  engines: string[];
  competitors_cap: number;
  tracked_count: number;
  rows: CompetitorRow[];
}

/** A domain in the Source Citation Index (scoring-models §5, aux-and-geo-analysis §10). */
export interface SourceDomain {
  domain: string;
  /** context_weight in [0,1], normalised across domains. */
  influence: number;
  citations: number;
  prompts: number;
  source_class: "community_forum" | "review_marketplace" | "developer_platform" | "encyclopedic" | "news_media" | "blog" | "vendor_owned" | "academic" | "government";
  /** Verified by fetching the cited URL and matching; null where it does not apply (a competitor's own site). */
  brand_present: boolean | null;
  verified_at: string | null;
  gap_severity: "critical" | "high" | "medium" | "low" | "none";
  seedable: boolean;
  top_urls: { url: string; citations: number }[];
  /** Tracked competitors present on this domain. */
  competitors_present: string[];
}

export interface SourceIndex {
  window: { from: string; to: string };
  /** Source Coverage, 0–100, reported beside AUX and never folded into a composite. */
  source_coverage: number | null;
  domains: SourceDomain[];
}

/** A seeding playbook (aux-and-geo-analysis §10). Nominara never posts on the customer's behalf. */
export interface Playbook {
  domain: string;
  target_url: string;
  why: string;
  rules: { quote: string; url: string }[];
  outline: string[];
  disclosure: string;
  do_not: string[];
  verification: string;
}

/** AUX Health (page-inventory §10, aux-and-geo-analysis §2–§5). */
export type AuxCategory = "crawler_access" | "structured_data" | "context_fitness" | "render_mode" | "entity_clarity" | "freshness";

export interface AuxAudit {
  audit_id: string;
  project_id: string;
  /** Scheduled, onboarding and post-fix audits are free; only `manual` is priced (FR-AX-UI-06). */
  trigger: "scheduled" | "onboarding" | "post_fix" | "manual";
  scope: "full" | "public_surface";
  status: "running" | "completed" | "failed";
  completed_at: string | null;
  pages_crawled: number;
  aux_score: number | null;
  uncapped_score: number | null;
  /** True while any critical crawler-access finding is open: the score is capped at 72. */
  capped: boolean;
  delta: number | null;
  rule_version: string;
  categories: { category: AuxCategory; weight: number; subscore: number }[];
  /** Rules not run on an unverified domain — always named (FR-AX-UI-05). */
  excluded_rules: { rule_code: string; title: string }[];
  passed: string[];
  credits_charged: number;
  /** Pending: the manual re-audit price for this project's page count. */
  manual_price: { credits: number; pages: number };
  next_scheduled_at: string | null;
}

export interface AuxFinding {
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
  kind: "created" | "status" | "assigned" | "goal" | "due" | "comment" | "completed" | "measured";
  actor: string;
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

/** Outcome attribution (page-inventory §12, scoring-models §11). Post-launch, P1. */
export interface AttributionConfig {
  enabled: boolean;
  snippet: string | null;
  /** Live "receiving data" indicator (FR-OA-UI-01). */
  receiving: boolean;
  last_event_at: string | null;
  gsc: { connected: boolean; property: string | null; last_sync_at: string | null };
}

export type AttributionPattern = "dual_visibility" | "ai_only" | "organic_only" | "ai_substitution_candidate" | "invisible_both";

export interface Attribution {
  window: { from: string; to: string };
  /** Sessions behind the figures; deltas are null below 30. */
  n_sessions: number;
  totals: { ai_sessions: number; ai_sessions_delta_pct: number | null; conversions: number; conversions_delta_pct: number | null; cvr: number | null; cvr_delta_pt: number | null };
  by_engine: { engine: string; sessions: number }[];
  unattributed_direct: number;
  urls: { url: string; citations: number; citation_velocity: number; ai_sessions: number; session_velocity_pct: number | null; conversions: number; cvr: number | null; pattern: AttributionPattern }[];
  /** Search Console AI-surface impressions — beside, never blended with, Nominara's own data. */
  gsc: { impressions: number; impressions_delta_pct: number | null; surfaces: string[] } | null;
}

/** Reports, sharing and themes (page-inventory §13, integrations-and-sharing §2–§5). */
export type ReportSection = "overview" | "growth_map" | "matrix" | "competitors" | "sources" | "tasks" | "aux";
export type PortalTab = "overview" | "growth_map" | "matrix" | "sources" | "tasks";

/** Generated server-side into every artifact; survives branding removal (NFR-AGY-05). */
export interface MethodologyFooter {
  data_through: string;
  engines: string[];
  timeframe: string;
  sample_size: number;
  live_capture_ratio: number | null;
  scoring_version: string;
  weight_overrides: Record<string, number> | null;
  note: string;
}

export interface ReportExport {
  export_id: string;
  format: "pdf" | "csv";
  filename: string;
  download_url: string;
  footer: MethodologyFooter;
  pdf: { used: number; cap: number | null };
}

export interface AgencyTheme {
  theme_id: string;
  name: string;
  is_default: boolean;
  color_primary: string;
  color_accent: string;
  color_bg: string;
  color_fg: string;
  font_family: string;
  logo_url: string | null;
  hide_nominara_brand: boolean;
}

export interface ShareToken {
  id: string;
  label: string;
  token_prefix: string;
  scope_project_ids: string[];
  scope_tabs: PortalTab[];
  hide_competitors: boolean;
  hide_costs: boolean;
  timeframe_lock: "30d" | "90d" | null;
  theme_id: string | null;
  password_required: boolean;
  allowed_email_domains: string[];
  max_views: number | null;
  view_count: number;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  last_viewed_at: string | null;
}

/** The secret is returned once, at mint time, and never again (FR-AGY-01k). */
export interface MintedShareToken {
  token: ShareToken;
  secret: string;
  url: string;
}

export interface ShareTokenView {
  at: string;
  ip: string;
  geo: string;
  user_agent: string;
  pages: number;
  duration_s: number;
}

export interface ScheduledReport {
  id: string;
  label: string;
  project_ids: string[];
  sections: ReportSection[];
  cadence: "weekly" | "biweekly" | "monthly" | "quarterly";
  day: number;
  hour: number;
  format: "pdf" | "csv" | "both";
  recipients: string[];
  paused: boolean;
  next_run_at: string | null;
  /** Every run is listed, including failures and cap skips — never silently dropped. */
  deliveries: { delivery_id: string; at: string; status: "delivered" | "failed" | "skipped_cap"; reason: string | null; recipients: number }[];
}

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
  citations: { slot: number; domain: string; is_owned: boolean }[];
  excerpt: string | null;
}

export interface ScanAggregate {
  sov_estimate: number | null;
  citation_count: number;
  owned_citation_count: number;
  sentiment_label: "positive" | "neutral" | "negative" | null;
  brand_present: boolean;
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
}

export type ToolResult =
  | { tool_key: "visibility_scan"; brand: string; url: string | null; query: string; engines: ScanEngineResult[]; aggregate: ScanAggregate; duration_ms: number; prefill: ConvertPrefill }
  | { tool_key: "prompt_research"; mode: "discover"; topic: string; candidates: { id: string; text: string; archetype: string; kept: boolean }[]; prefill: ConvertPrefill }
  | {
      tool_key: "prompt_research";
      mode: "run";
      prompts: string[];
      engines: string[];
      entities: { label: string; share: number; mentions: number }[];
      also_once: string[];
      domains: { domain: string; citations: number }[];
      prefill: ConvertPrefill;
    }
  | { tool_key: "competitor_finder"; url: string; category: string; query: string; engine: string; captured_at: string; entities: { label: string; rank: number; domain: string; excerpt: string }[]; prefill: ConvertPrefill }
  | {
      tool_key: "aux_audit";
      mode: "site_files" | "full";
      domain: string;
      url: string;
      verified: boolean;
      cached: boolean;
      site_files: { file: string; status: number | null; verdicts: { agent: string; verdict: "allowed" | "blocked" | "not_mentioned"; line: string | null }[]; note: string | null }[];
      score: { aux_score: number; capped: boolean; categories: { category: AuxCategory; subscore: number }[] } | null;
      findings: AuxFinding[];
      excluded_rules: { rule_code: string; title: string }[];
      raw_vs_rendered: { raw_tokens: number; rendered_tokens: number } | null;
      pages: number;
      prefill: ConvertPrefill;
    }
  | { tool_key: "schema_builder"; url: string; findings: SchemaFinding[] };

export interface SchemaFinding {
  rule_code: string;
  severity: Severity;
  /** The rendering consequence leads (FR-TL-04c); the rule is secondary text. */
  consequence: string;
  detail: string;
}

export interface ToolRunDetail extends ToolRun {
  engines: string[];
  /** Verbatim notes: what the tool did and did not check (FR-TL-08). */
  notes: string[];
  expires_at: string;
  converted_project_id: string | null;
  result: ToolResult;
}

export interface CompareResult {
  tool_key: string;
  older: { tool_run_id: string; created_at: string; expires_at: string };
  newer: { tool_run_id: string; created_at: string; expires_at: string };
  scan: { engine: string; presence: [boolean | null, boolean | null]; rank: [number | null, number | null]; sov: [number | null, number | null]; sentiment: [string | null, string | null]; citations_gained: string[]; citations_lost: string[]; excerpt_diff: { op: "same" | "add" | "del"; text: string }[] }[] | null;
  audit: { score: [number | null, number | null]; resolved: string[]; regressed: string[]; new: string[] } | null;
}

/** Pending on GET /billing/wallet: the shared daily counter for capture-backed tools (FR-SCAN-01j). */
export interface DailyLookups {
  used: number;
  limit: number;
  resets_at: string;
}

/** Settings (page-inventory §15). */
export interface WorkspaceDetail {
  id: string;
  name: string;
  slug: string;
  region: "us-east-1" | "eu-central-1";
  timezone: string;
  org_type: "in_house" | "agency";
  plan_key: string;
  created_at: string;
  /** Set by DELETE: the workspace is removed after a 30-day grace period. */
  deletion_scheduled_at: string | null;
}

export interface ApiKey {
  id: string;
  label: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  category: "security" | "billing" | "workspace" | "data";
  severity: "info" | "notice" | "warning";
  ip: string | null;
}

export interface Invoice {
  id: string;
  number: string;
  period: string;
  amount_usd: string;
  status: "paid" | "open" | "void";
  url: string;
}

export interface AutoTopup {
  enabled: boolean;
  pack_key: string | null;
  threshold: number | null;
  max_per_cycle: number | null;
  used_this_cycle: number;
}

export interface CreditPack {
  key: string;
  credits: number;
  price_usd: string;
  min_plan_key: string;
}

export interface Addon {
  key: "extra_project" | "extra_seat";
  quantity: number;
  monthly_usd: number;
  /** What one unit grants — an extra project always carries its own prompt slots (FR-CRD-05). */
  grants: string;
}

export interface GscConnection {
  connected: boolean;
  property: string | null;
  health: "healthy" | "unauthorized" | "syncing" | null;
  last_sync_date: string | null;
}

export interface CustomDomain {
  id: string;
  hostname: string;
  status: "pending" | "active" | "failed";
  cert_status: "pending" | "issuing" | "issued";
  records: { type: "CNAME" | "TXT"; name: string; value: string }[];
  dns_verified_at: string | null;
}
