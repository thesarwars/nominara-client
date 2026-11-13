/**
 * Response types derived from the generated @nominara/client — never hand-written
 * (project-structure §6). Each alias is the `data` field of the documented envelope.
 */
import type { ErrorCode, paths } from "@nominara/client";

type JsonOf<R> = R extends { content: { "application/json": infer B } } ? B : never;
type Success<Op> = Op extends { responses: infer R }
  ? R extends { 200: infer S }
    ? JsonOf<S>
    : R extends { 201: infer S }
      ? JsonOf<S>
      : R extends { 202: infer S }
        ? JsonOf<S>
        : never
  : never;
type DataOf<Op> = Success<Op> extends { data: infer D } ? D : never;
type BodyOf<Op> = Op extends { requestBody?: { content: { "application/json": infer B } } } ? B : never;

export type Entitlements = DataOf<paths["/v1/billing/entitlements"]["get"]>;
/** GET /v1/public/plans: live, published entitlement values per plan (STORY-103). Public; no session needed. */
export type PublicPlans = DataOf<paths["/v1/public/plans"]["get"]>;
export type Wallet = DataOf<paths["/v1/billing/wallet"]["get"]>;
export type WorkspaceList = DataOf<paths["/v1/workspaces"]["get"]>;
export type Workspace = DataOf<paths["/v1/workspaces"]["post"]>;
export type CreateWorkspaceBody = BodyOf<paths["/v1/workspaces"]["post"]>;
export type CreateInvitationBody = BodyOf<paths["/v1/workspaces/{id}/invitations"]["post"]>;
export type ActionItem = DataOf<paths["/v1/workspaces/{id}/action-items"]["get"]>[number];
export type ActionItemPrimaryAction = ActionItem["primary_action"];
export type ProjectList = DataOf<paths["/v1/projects"]["get"]>;
export type ProjectListItem = ProjectList[number];
export type ProjectEnginesRead = DataOf<paths["/v1/projects/{id}/engines"]["get"]>;
export type ProjectEngines = DataOf<paths["/v1/projects/{id}/engines"]["put"]>;
export type ProjectEngineOverride = BodyOf<paths["/v1/projects/{id}/engines"]["put"]>["engines"][number];
export type CreateProjectBody = BodyOf<paths["/v1/projects"]["post"]>;
export type CreateProjectResult = DataOf<paths["/v1/projects"]["post"]>;
/** POST /v1/projects/fingerprint (STORY-195): a pre-creation reading of the site. `status: "unavailable"` is an answer, not an error. */
export type Fingerprint = DataOf<paths["/v1/projects/fingerprint"]["post"]>;
/** GET /v1/business-categories (STORY-189): the fixed taxonomy the category picker lists. No tenant data. */
export type BusinessCategories = DataOf<paths["/v1/business-categories"]["get"]>;
export type BusinessCategory = BusinessCategories["categories"][number];
/** GET /v1/projects/{id}/benchmark (STORY-176): category-relative values. `engines` is null, never [] and never zeros, when no aggregate is published. */
export type ProjectBenchmark = DataOf<paths["/v1/projects/{id}/benchmark"]["get"]>;
export type CategoryBenchmarkEngine = NonNullable<ProjectBenchmark["engines"]>[number];
/** POST /v1/tools/schema-builder/url (STORY-083 AC5): the run is accepted (202) and read from GET /v1/tools/runs/{id}. Free. */
export type SchemaBuilderUrlAccepted = DataOf<paths["/v1/tools/schema-builder/url"]["post"]>;
export type Discovery = DataOf<paths["/v1/projects/{id}/discovery"]["get"]>;
export type GeneratePromptsBody = BodyOf<paths["/v1/projects/{id}/prompts/generate"]["post"]>;
/** 202 (decision 95a): generation is a background job. The body names the pass; `result` arrives on the GET below. */
export type GeneratePromptsAccepted = DataOf<paths["/v1/projects/{id}/prompts/generate"]["post"]>;
/** GET /v1/projects/{id}/prompts/generations/{generationId}: `status` pending | running | succeeded | failed. */
export type PromptGeneration = DataOf<paths["/v1/projects/{id}/prompts/generations/{generationId}"]["get"]>;
/** The old synchronous pass shape (variants, rejected, coverage, summary), now `PromptGeneration.result`: non-null exactly when `succeeded`. */
export type PromptGenerationResult = NonNullable<PromptGeneration["result"]>;
export type PromptGenerationFailureCode = NonNullable<PromptGeneration["failure_code"]>;
export type Scorecards = DataOf<paths["/v1/projects/{id}/scorecards"]["get"]>;
export type ScorecardEntry = Scorecards["blended"];
export type GrowthMap = DataOf<paths["/v1/projects/{id}/growth-map"]["get"]>;
export type GrowthSeries = GrowthMap["series"][number];
export type Milestone = GrowthMap["milestones"][number];
export type GrowthMapGranularity = GrowthMap["granularity"];
type GrowthMapQuery = NonNullable<paths["/v1/projects/{id}/growth-map"]["get"]["parameters"]["query"]>;
/**
 * STORY-066 — the growth-map query's timeframes, READ FROM THE PUBLISHED CONTRACT (`getProjectGrowthMap`'s `timeframe`
 * query parameter, generated from the API's zod enum). The granularity is never sent — the server auto-selects it
 * (24h → hour, ≤90d → day, >90d → week) and a mismatched one is a 400.
 */
export type GrowthMapTimeframe = Exclude<NonNullable<GrowthMapQuery["timeframe"]>, "custom">;
/** STORY-090: the contract also publishes `custom` (with `from` and `to`); it is a range the filter bar owns, not one of the Growth Map's own preset buttons. */
export type GrowthMapQueryTimeframe = GrowthMapTimeframe | "custom";
/** Every published timeframe exactly once, in the switch's order: a timeframe added or dropped upstream fails `satisfies`. */
const TIMEFRAME_ORDER = { "24h": 0, "7d": 1, "30d": 2, "90d": 3, "180d": 4, "365d": 5 } as const satisfies Record<GrowthMapTimeframe, number>;
export const GROWTH_MAP_TIMEFRAMES: readonly GrowthMapTimeframe[] = (Object.keys(TIMEFRAME_ORDER) as GrowthMapTimeframe[]).sort(
  (a, b) => TIMEFRAME_ORDER[a] - TIMEFRAME_ORDER[b],
);
/**
 * GET /v1/tools/runs is a cursor-paged LIST, but the published openapi (STORY-078, `listToolRuns`) types `data` as ONE
 * run object, not an array (its `responseSchema` is the item schema where `listOf` expects the array schema, as
 * `listProjects` does). Reported to the API; `ListItem` reads the element either way, so it needs no change when that is fixed.
 */
type ListItem<T> = T extends readonly (infer E)[] ? E : T;
export type ApiToolRun = ListItem<DataOf<paths["/v1/tools/runs"]["get"]>>;
export type ApiToolRunDetail = DataOf<paths["/v1/tools/runs/{id}"]["get"]>;
/** GET /v1/tools (STORY-078 AC23): the catalog for the caller's plan; a tool the plan lacks is a descriptor with `enabled: false`, never a missing entry. */
export type ToolCatalog = DataOf<paths["/v1/tools"]["get"]>;
export type ToolCatalogEntry = ToolCatalog["tools"][number];
/** STORY-095 AC12: the shared daily lookup meter, `{ used, cap }` (`cap` null = the plan sets none, not 0), served with the catalog and the wallet and usage reads. */
export type DailyLookups = NonNullable<ToolCatalog["daily_lookups"]>;
export type VisibilityScanEstimate = DataOf<paths["/v1/tools/visibility-scan/estimate"]["get"]>;
/** STORY-080 — Prompt Research: Discover (free, stores nothing), Keep (charged per prompt kept), Run (accepted, answered by the worker). */
export type PromptResearchDiscover = DataOf<paths["/v1/tools/prompt-research/discover"]["post"]>;
export type PromptResearchKeep = DataOf<paths["/v1/tools/prompt-research/keep"]["post"]>;
export type PromptResearchEstimate = DataOf<paths["/v1/tools/prompt-research/estimate"]["get"]>;
export type PromptResearchAccepted = DataOf<paths["/v1/tools/prompt-research/run"]["post"]>;
/** STORY-081 — Competitor Finder: accepted (202) and answered by the worker; the result is read from the stored run. */
export type CompetitorFinderAccepted = DataOf<paths["/v1/tools/competitor-finder"]["post"]>;
/** STORY-082 — AUX Audit tool: accepted (202, already `completed` for a cached site-files answer) and the free paired estimate. */
export type AuxAuditToolAccepted = DataOf<paths["/v1/tools/aux-audit"]["post"]>;
export type AuxAuditToolEstimate = DataOf<paths["/v1/tools/aux-audit/estimate"]["get"]>;
/** STORY-084 — Compare Runs: a free read of two stored runs (POST, decision 79) and the runs one run can be compared with (the pair index). */
export type CompareRunsResult = DataOf<paths["/v1/tools/compare-runs"]["post"]>;
export type ComparableRuns = DataOf<paths["/v1/tools/runs/{id}/comparable"]["get"]>;
/** STORY-083 — Schema Builder Save (decision 78a): findings only, never the pasted markup. */
export type SchemaBuilderBody = BodyOf<paths["/v1/tools/schema-builder"]["post"]>;
export type SchemaBuilderSaved = DataOf<paths["/v1/tools/schema-builder"]["post"]>;
export type ConvertToolRunBody = BodyOf<paths["/v1/tools/runs/{id}/convert"]["post"]>;
export type ConvertToolRunResult = DataOf<paths["/v1/tools/runs/{id}/convert"]["post"]>;
export type RunEstimate = DataOf<paths["/v1/projects/{id}/runs/estimate"]["post"]>;
export type Run = DataOf<paths["/v1/runs/{id}"]["get"]>;
export type UndoRunResult = DataOf<paths["/v1/runs/{id}/undo"]["post"]>;
export type UndoRefusal = NonNullable<UndoRunResult["refusal"]>;
export type CancelRunResult = DataOf<paths["/v1/runs/{id}/cancel"]["post"]>;
export type OauthStart = DataOf<paths["/v1/auth/oauth/{provider}/start"]["post"]>;
export type PromptList = DataOf<paths["/v1/projects/{id}/prompts"]["get"]>;
export type PromptListItem = PromptList["prompts"][number];
export type CreatePromptBody = BodyOf<paths["/v1/projects/{id}/prompts"]["post"]>;
export type CreatePromptResult = DataOf<paths["/v1/projects/{id}/prompts"]["post"]>;
export type UpdatePromptBody = BodyOf<paths["/v1/prompts/{id}"]["patch"]>;
export type ActivatePromptsResult = DataOf<paths["/v1/projects/{id}/prompts/activate"]["post"]>;
export type PromptActivationPreview = DataOf<paths["/v1/projects/{id}/prompts/activate/preview"]["post"]>;
export type OwnershipTransfer = DataOf<paths["/v1/workspaces/{id}/transfer-ownership"]["post"]>;
export type RevokeOtherSessionsResult = DataOf<paths["/v1/me/sessions/revoke-others"]["post"]>;
/** STORY-096 AC4/AC7: one of the caller's own live sessions. No IP, no raw user agent: browser, OS and device class only. */
export type MySession = DataOf<paths["/v1/me/sessions"]["get"]>[number];
export type Matrix = DataOf<paths["/v1/projects/{id}/matrix"]["get"]>;
export type MatrixRow = Matrix["prompts"][number];
export type MatrixCell = MatrixRow["cells"][number];
export type ResultDocument = DataOf<paths["/v1/results/{id}"]["get"]>;
/** STORY-096 AC3: GET /billing/retention-purge. Raw counts are captures; rollup and attribution counts are DAYS; `from_days: null` is "no limit". */
export type RetentionPurge = DataOf<paths["/v1/billing/retention-purge"]["get"]>;
export type RetentionPurgeSection = NonNullable<RetentionPurge["raw"]>;
/** STORY-185: GET/POST /billing/retention-export. `status` is requested | building | ready | failed | expired | superseded. */
export type RetentionExportState = DataOf<paths["/v1/billing/retention-export"]["get"]>;
export type RetentionExport = NonNullable<RetentionExportState["export"]>;
export type Subscription = DataOf<paths["/v1/billing/subscription"]["get"]>;
/** STORY-068 — the caller's inbox (api-specification.md "Notifications"). */
export type NotificationList = DataOf<paths["/v1/workspaces/{id}/notifications"]["get"]>;
export type Notification = NotificationList["notifications"][number];
export type NotificationDeepLink = NonNullable<Notification["deep_link"]>;
export type MarkNotificationReadResult = DataOf<paths["/v1/workspaces/{id}/notifications/{notificationId}/read"]["post"]>;
export type MarkAllNotificationsReadResult = DataOf<paths["/v1/workspaces/{id}/notifications/read-all"]["post"]>;
export type NotificationPreferences = DataOf<paths["/v1/workspaces/{id}/notification-preferences"]["get"]>;
export type UpdateNotificationPreferencesBody = BodyOf<paths["/v1/workspaces/{id}/notification-preferences"]["patch"]>;
export type PlanChangePreview = DataOf<paths["/v1/billing/subscription/change/preview"]["post"]>;
export type PlanChangeResult = DataOf<paths["/v1/billing/subscription/change"]["post"]>;
export type PlanChangeCancelled = DataOf<paths["/v1/billing/subscription/change"]["delete"]>;
export type PlanQuote = NonNullable<PlanChangePreview["quote"]>;
export type DowngradeExcessItem = PlanChangePreview["exceeds"][number];
/** STORY-077 D2: what the customer keeps at a pending downgrade's cut-over. */
export type DowngradeKeep = DataOf<paths["/v1/billing/subscription/change/keep"]["get"]>;
export type DowngradeKeepBody = BodyOf<paths["/v1/billing/subscription/change/keep"]["put"]>;
export type Ledger = DataOf<paths["/v1/billing/wallet/ledger"]["get"]>;
export type LedgerEntry = Ledger[number];
export type Members = DataOf<paths["/v1/workspaces/{id}/members"]["get"]>;
export type Invitations = DataOf<paths["/v1/workspaces/{id}/invitations"]["get"]>;
export type Passkeys = DataOf<paths["/v1/me/passkeys"]["get"]>;
export type OauthLinks = DataOf<paths["/v1/me/oauth"]["get"]>;
export type LedgerQuery = NonNullable<paths["/v1/billing/wallet/ledger"]["get"]["parameters"]["query"]>;
/** STORY-116: the attribution config (`config: null` is "nothing connected") and the per-URL report. */
export type AttributionConfigState = DataOf<paths["/v1/projects/{id}/attribution/config"]["get"]>;
export type AttributionConfig = NonNullable<AttributionConfigState["config"]>;
export type AttributionReport = DataOf<paths["/v1/projects/{id}/attribution"]["get"]>;
export type AttributionRow = AttributionReport["rows"][number];
export type AttributionPattern = AttributionRow["pattern"];
/** STORY-115: the Search Console connection (by connection id), the consent start, a queued sync and the per-project correlation. */
export type GscConnection = DataOf<paths["/v1/integrations/gsc/{id}"]["get"]>;
export type GscProjectConnection = DataOf<paths["/v1/projects/{id}/gsc"]["get"]>;
export type GscHealth = GscConnection["health_status"];
export type GscOauthStart = DataOf<paths["/v1/integrations/gsc/oauth/start"]["post"]>;
export type GscSync = DataOf<paths["/v1/integrations/gsc/{id}/sync"]["post"]>;
export type GscCorrelation = DataOf<paths["/v1/projects/{id}/gsc/correlation"]["get"]>;
/** STORY-115 AC11 (classic half): the project's Search Console queries offered as prompt candidates, labelled as real Google queries. */
export type GscPromptCandidates = DataOf<paths["/v1/projects/{id}/gsc/prompt-candidates"]["get"]>;
/** STORY-192: the alignment session. Open answers 202 `pending`; the read and the draft edit return one payload; the patch is the AUX patch wire shape. */
/** STORY-192: the pages, topics and earlier sessions a project can open an alignment on. */
export type GeoAlignmentTargets = DataOf<paths["/v1/geo/alignment/targets"]["get"]>;
export type GeoAlignmentOpened = DataOf<paths["/v1/geo/alignment"]["post"]>;
export type GeoAlignment = DataOf<paths["/v1/geo/alignment/{id}"]["get"]>;
export type GeoAlignmentRecommendation = GeoAlignment["recommendations"][number];
export type GeoAlignmentPatch = DataOf<paths["/v1/geo/alignment/{id}/patch"]["post"]>;
export type DomainVerification = DataOf<paths["/v1/projects/{id}/domain-verification"]["get"]>;
export type VerificationState = DataOf<paths["/v1/projects/{id}/domain-verification"]["post"]>;
export type VerificationMethod = VerificationState["method"];
/**
 * Paginated list routes (`listOf: true` in nominara-api) put the ROW type, not an array, in the
 * generated document's `data` (the runtime envelope's `data` is the array of rows). Item types are
 * taken from either form so the day the document says "array" nothing here changes.
 * Reported to the API team with the checkpoint-3 evidence.
 */
type RowOf<D> = D extends readonly (infer I)[] ? I : D;
export type AuxAudit = RowOf<DataOf<paths["/v1/projects/{id}/aux-audits"]["get"]>>;
/** POST /v1/projects/{id}/aux-audits answers 202: the audit queued (or already failed and refunded), not the finished audit. */
export type AuxAuditTriggered = DataOf<paths["/v1/projects/{id}/aux-audits"]["post"]>;
/** POST /v1/projects/{id}/aux-audits/preview: the price, with nothing charged. */
export type AuxAuditPreview = DataOf<paths["/v1/projects/{id}/aux-audits/preview"]["post"]>;
export type AuxFinding = RowOf<DataOf<paths["/v1/projects/{id}/aux-findings"]["get"]>>;
/** The copy-ready patch an AUX finding carries (STORY-053): served as `patch` on the finding and by GET /v1/patches/{id}. */
export type AuxPatch = NonNullable<AuxFinding["patch"]>;
/** The before/after of re-scoring a stored capture (STORY-034): POST /v1/results/{id}/reparse. Free. */
export type ReparseDiff = DataOf<paths["/v1/results/{id}/reparse"]["post"]>;
export type UpdateAuxFindingBody = BodyOf<paths["/v1/aux-findings/{id}"]["patch"]>;
export type Displacement = RowOf<DataOf<paths["/v1/projects/{id}/displacements"]["get"]>>;
export type RecoveryPlan = DataOf<paths["/v1/displacements/{id}/recovery-plan"]["post"]>;
export type DisplacementDismissal = DataOf<paths["/v1/displacements/{id}/dismiss"]["post"]>;
export type ScheduledReport = DataOf<paths["/v1/scheduled-reports"]["get"]>[number];
export type ScheduledReportBody = BodyOf<paths["/v1/scheduled-reports"]["post"]>;
/** Widened locally: the API adds "sending"; the union absorbs it once the generated client carries it too. */
export type DeliveryStatus = ScheduledReport["deliveries"][number]["status"] | "sending";
export type ScheduleDelivery = Omit<ScheduledReport["deliveries"][number], "status"> & { status: DeliveryStatus };
export type PortalOverview = DataOf<paths["/v1/portal/overview"]["get"]>;
export type AuditEvent = RowOf<DataOf<paths["/v1/audit-log"]["get"]>>;
export type AuditLogQuery = NonNullable<paths["/v1/audit-log"]["get"]["parameters"]["query"]>;
export type PortalGrowthMap = DataOf<paths["/v1/portal/growth-map"]["get"]>;
export type PortalTasks = DataOf<paths["/v1/portal/tasks"]["get"]>;
export type PortalSources = DataOf<paths["/v1/portal/sources"]["get"]>;
export type PortalMatrix = DataOf<paths["/v1/portal/matrix"]["get"]>;

export type { ErrorCode };

/** RFC 9457 problem `error` member (api-specification §2). */
export interface Problem {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
  remediation?: { kind: string; [k: string]: unknown };
  request_id: string;
}

/** Wallet state carried on every authenticated response (NFR-API-12). */
export interface WalletHeaders {
  available: number;
  reserved: number;
  expiring: number;
  cycleEnd: string | null;
  plan: string | null;
}

/** List envelope `pagination` member (contracts/common/pagination.schema.ts). */
export interface Pagination {
  cursor_next: string | null;
  has_more: boolean;
  limit: number;
}

export interface ResponseMeta {
  request_id: string;
  scoring_version: string;
  computed_at: string;
}

export type ApiResult<T> =
  | { ok: true; data: T; wallet: WalletHeaders | null; meta?: ResponseMeta; pagination?: Pagination; demo?: true; /** The response's strong `ETag`, when it sent one — the value a later `If-Match` must carry. */ etag?: string }
  | { ok: false; status: number; error: Problem; wallet: WalletHeaders | null; demo?: true };

export function parseWalletHeaders(h: Headers): WalletHeaders | null {
  const available = h.get("x-nominara-credits-available");
  if (available === null) return null;
  return {
    available: Number(available),
    reserved: Number(h.get("x-nominara-credits-reserved") ?? 0),
    expiring: Number(h.get("x-nominara-credits-expiring") ?? 0),
    cycleEnd: h.get("x-nominara-credits-cycle-end"),
    plan: h.get("x-nominara-plan"),
  };
}

export type Me = DataOf<paths["/v1/me"]["get"]>;
/**
 * The Command Center view model: the wire shape of GET /v1/workspaces/{id}/summary, used as is. OWNER DECISION
 * 2026-10-23 (STORY-089 Matrix AC2, FR-DASH-01): the matrix renders from that ONE request, replacing the NEW-A-11
 * composition over paged GET /v1/projects. The health counts are the server's scoped figures (a scoped role's
 * `projects_used` counts only its projects), and the engines are the scoped set's entitled engines with their capture
 * provenance; nothing here is recounted or derived client-side.
 */
export type WorkspaceSummaryWire = DataOf<paths["/v1/workspaces/{id}/summary"]["get"]>;
export type WorkspaceSummary = WorkspaceSummaryWire;
export type ProjectSummaryRow = WorkspaceSummaryWire["projects"][number];
export type GeoDigest = DataOf<paths["/v1/projects/{id}/geo-insights"]["get"]>;
export type GeoAnalysisSummary = NonNullable<GeoDigest["analyses"]>[number];
export type GeoSlug = GeoAnalysisSummary["slug"];
export type Lever = GeoDigest["levers"][number];
export type GeoAction = DataOf<paths["/v1/projects/{id}/geo-insights/{analysis}"]["get"]>["actions"][number];
export type Persona = NonNullable<Me["persona"]>;
export type Topic = Topics["topics"][number];
export type CompetitorRow = CompetitorPanel["rows"][number];
export type SourceDomain = SourceIndex["domains"][number];
export type Topics = DataOf<paths["/v1/projects/{id}/topics"]["get"]>;
export type CompetitorPanel = DataOf<paths["/v1/projects/{id}/competitors/panel"]["get"]>;
export type SourceIndex = DataOf<paths["/v1/projects/{id}/sources"]["get"]>;
export type Playbook = DataOf<paths["/v1/projects/{id}/sources/{domain}/playbook"]["get"]>;
export type AgencyThemes = DataOf<paths["/v1/agency/theme"]["get"]>;
/** What the agency's editor reads and writes: the portal theme plus the two email fields (STORY-100 AC10). */
export type AgencyThemeAdmin = AgencyThemes[number];
/** What PUT /agency/theme answers: the saved theme plus what the style and footer sanitisers left out (STORY-097). */
export type AgencyThemeSaved = DataOf<paths["/v1/agency/theme"]["put"]>;
/** What a portal viewer is sent: the editor's theme WITHOUT the agency's mail configuration. */
export type AgencyTheme = Omit<AgencyThemeAdmin, "email_from_name" | "email_reply_to" | "email_footer_html">;
export type CheckoutSessionBody = BodyOf<paths["/v1/billing/checkout-session"]["post"]>;
export type CheckoutSession = DataOf<paths["/v1/billing/checkout-session"]["post"]>;
export type ShareToken = DataOf<paths["/v1/share-tokens"]["get"]>[number];
export type MintedShareToken = DataOf<paths["/v1/share-tokens"]["post"]>;
export type MintShareTokenBody = BodyOf<paths["/v1/share-tokens"]["post"]>;
export type ShareTokenView = DataOf<paths["/v1/share-tokens/{id}/views"]["get"]>[number];
export type PortalTab = ShareToken["scope_tabs"][number];
export type WorkspaceDeleted = DataOf<paths["/v1/workspaces/{id}"]["delete"]>;
export type WorkspaceUpdated = DataOf<paths["/v1/workspaces/{id}"]["patch"]>;
export type TrackedCompetitor = DataOf<paths["/v1/projects/{id}/competitors"]["post"]>;
export type BillingPortalSession = DataOf<paths["/v1/billing/portal-session"]["post"]>;
export type ThemeAssetUploadBody = BodyOf<paths["/v1/themes/{id}/assets"]["post"]>;
export type ThemeAssetUploaded = DataOf<paths["/v1/themes/{id}/assets"]["post"]>;
export type AgencyThemeBody = BodyOf<paths["/v1/agency/theme"]["put"]>;
export type MemberUpdated = DataOf<paths["/v1/members/{id}"]["patch"]>;

// STORY-076a / NEW-D-2 / NEW-D-4 / NEW-D-5 (Track D).
export type CreditPack = DataOf<paths["/v1/billing/credit-packs"]["get"]>[number];
export type CreditPackPurchase = DataOf<paths["/v1/billing/credit-packs/{key}/purchase"]["post"]>;
export type ApiKey = DataOf<paths["/v1/api-keys"]["get"]>[number];
export type CreatedApiKey = DataOf<paths["/v1/api-keys"]["post"]>;
export type CreateApiKeyBody = BodyOf<paths["/v1/api-keys"]["post"]>;
export type AccessGrant = DataOf<paths["/v1/trust/access-grants"]["get"]>[number];

// NEW-E-FE (Track E): the methodology footer and the on-demand export.
export type MethodologyFooter = DataOf<paths["/v1/projects/{id}/reports/methodology"]["get"]>;
/** The portal's footer: `sample_size` is dropped when the share hides costs (owner decision 2026-10-08), so it is optional. */
export type PortalFooter = Omit<MethodologyFooter, "sample_size"> & { sample_size?: number };
export type ReportExport = DataOf<paths["/v1/projects/{id}/reports/export"]["post"]>;
export type ReportExportBody = BodyOf<paths["/v1/projects/{id}/reports/export"]["post"]>;
export type ReportSection = ReportExportBody["sections"][number];
/** NEW-A-1 checkpoint-2: shapes the API now serves for what used to be hand-declared in pending.ts. */
export type WorkspaceDetail = DataOf<paths["/v1/workspaces/{id}"]["get"]>;
export type ApiKeyPermission = CreateApiKeyBody["permissions"][number];
export type ServedTask = DataOf<paths["/v1/projects/{id}/tasks"]["get"]>[number];
export type CreateTaskBody = BodyOf<paths["/v1/projects/{id}/tasks"]["post"]>;
export type UpdateTaskBody = BodyOf<paths["/v1/tasks/{id}"]["patch"]>;
export type TaskCompletion = DataOf<paths["/v1/tasks/{id}/complete"]["post"]>;
export type ServedTaskEvent = DataOf<paths["/v1/tasks/{id}/events"]["get"]>[number];
export type CommandParse = DataOf<paths["/v1/command/parse"]["post"]>;
/** A served intent: everything a parse can resolve to except the absence of one. */
export type CommandIntent = Exclude<CommandParse["intent"], "unresolved">;
/** One action of a parse, personalised for the caller: `disabled_reason` and `credit_estimate` are the caller's own. */
export type CommandParseAction = CommandParse["actions"][number];
/** STORY-085 AC3: GET /v1/command/entities, the bounded, prefetched entity index. */
export type CommandEntityIndex = DataOf<paths["/v1/command/entities"]["get"]>;
export type CommandExecuteBody = BodyOf<paths["/v1/command/execute"]["post"]>;
export type CommandExecuted = DataOf<paths["/v1/command/execute"]["post"]>;

/** Checkpoint 3 (fe-4a): billing settings, goals and rendering quality, now served. */
export type AutoTopup = DataOf<paths["/v1/billing/wallet/auto-topup"]["put"]>;
export type AutoTopupBody = BodyOf<paths["/v1/billing/wallet/auto-topup"]["put"]>;
export type Invoice = DataOf<paths["/v1/billing/invoices"]["get"]>[number];
export type Addon = DataOf<paths["/v1/billing/addons"]["get"]>[number];
export type AddonKind = Addon["kind"];
/** The 202 answer to an add-on change: `status: "pending"` until the billing webhook reconciles. */
export type AddonChange = DataOf<paths["/v1/billing/addons"]["post"]>;
export type BillingUsage = DataOf<paths["/v1/billing/usage"]["get"]>;
export type Goal = DataOf<paths["/v1/projects/{id}/goals"]["get"]>[number];
export type CreateGoalBody = BodyOf<paths["/v1/projects/{id}/goals"]["post"]>;
export type RenderingQuality = DataOf<paths["/v1/projects/{id}/rendering-quality"]["get"]>;
export type RenderingAttribute = RenderingQuality["blended"]["attributes"][number];
/** STORY-031 AC7/AC11 — GET /v1/engines/status: per-engine catalog status + live breaker state (global data, any member). */
export type EngineStatus = DataOf<paths["/v1/engines/status"]["get"]>;
export type EngineStatusEntry = EngineStatus["engines"][number];
/** STORY-090 AC7/AC8: the project's own engine health, `{engine_key, state: healthy|degraded|unavailable, since}[]`. */
export type ProjectEngineHealth = DataOf<paths["/v1/projects/{id}/engine-health"]["get"]>;
