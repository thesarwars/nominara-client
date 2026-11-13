/**
 * TanStack Query keys and staleTime table (ui-ux §2). Every key starts with the workspace id, so a
 * workspace switch can drop the whole cache in one call and no row survives into another tenant.
 */
export const qk = {
  me: () => ["me"] as const,
  /** STORY-103 AC8: global, not workspace data (the same body for everyone); a switch resets it with the rest, harmlessly. */
  publicPlans: () => ["public-plans"] as const,
  /** STORY-189: GET /v1/business-categories is the same body for everyone (a global read-only table), so the key carries no workspace. */
  businessCategories: () => ["business-categories"] as const,
  workspaces: () => ["workspaces"] as const,
  ws: (ws: string) => ["ws", ws] as const,
  workspace: (ws: string) => ["ws", ws, "workspace"] as const,
  entitlements: (ws: string) => ["ws", ws, "entitlements"] as const,
  subscription: (ws: string) => ["ws", ws, "subscription"] as const,
  planChangePreview: (ws: string, target: string, attempt: number) => ["ws", ws, "plan-change-preview", target, attempt] as const,
  /** STORY-096 AC3: the per-project list of what a pending retention shortening will purge. */
  retentionPurge: (ws: string) => ["ws", ws, "retention-purge"] as const,
  /** STORY-185: the workspace's retention export (GET /billing/retention-export). Its status is kept current by a slow refetch while it builds, not by an event. */
  retentionExport: (ws: string) => ["ws", ws, "retention-export"] as const,
  downgradeKeep: (ws: string) => ["ws", ws, "downgrade-keep"] as const,
  wallet: (ws: string) => ["ws", ws, "wallet"] as const,
  accessGrants: (ws: string) => ["ws", ws, "access-grants"] as const,
  summary: (ws: string, f?: object) => (f ? (["ws", ws, "summary", f] as const) : (["ws", ws, "summary"] as const)),
  actionItems: (ws: string) => ["ws", ws, "action-items"] as const,
  notifications: (ws: string) => ["ws", ws, "notifications"] as const,
  notificationPreferences: (ws: string) => ["ws", ws, "notification-preferences"] as const,
  projects: (ws: string) => ["ws", ws, "projects"] as const,
  /** STORY-085 AC3: the command bar's bounded entity index. Fetched once per session; see lib/command/entity-index.ts for what invalidates it. */
  commandEntities: (ws: string) => ["ws", ws, "command-entities"] as const,
  toolCatalog: (ws: string) => ["ws", ws, "tool-catalog"] as const,
  toolRuns: (ws: string, f?: object) => (f ? (["ws", ws, "tool-runs", f] as const) : (["ws", ws, "tool-runs"] as const)),
  toolRun: (ws: string, id: string) => ["ws", ws, "tool-run", id] as const,
  /** A stored comparison read back from its two runs (free). */
  compareRun: (ws: string, base: string, compare: string) => ["ws", ws, "tool-run", "compare", base, compare] as const,
  /** STORY-079: the free paired estimate for a Visibility Scan (price, engines, wallet). */
  promptResearchEstimate: (ws: string, mode: "keep" | "run", count: number) => ["ws", ws, "tool-prompt-research-estimate", mode, count] as const,
  /** STORY-082: the free paired estimate for a full AUX audit, by requested page count (null = the plan's maximum). */
  auxAuditEstimate: (ws: string, pages: number | null) => ["ws", ws, "tool-aux-audit-estimate", pages] as const,
  scanEstimate: (ws: string) => ["ws", ws, "tool-scan-estimate"] as const,
  project: (ws: string, id: string) => ["ws", ws, "project", id] as const,
  projectEngines: (ws: string, id: string) => ["ws", ws, "project", id, "engines"] as const,
  scorecards: (ws: string, id: string, f?: object) => (f ? (["ws", ws, "project", id, "scorecards", f] as const) : (["ws", ws, "project", id, "scorecards"] as const)),
  growthMap: (ws: string, id: string, f?: object) => (f ? (["ws", ws, "project", id, "growth-map", f] as const) : (["ws", ws, "project", id, "growth-map"] as const)),
  geo: (ws: string, id: string) => ["ws", ws, "project", id, "geo"] as const,
  geoAnalysis: (ws: string, id: string, slug: string) => ["ws", ws, "project", id, "geo", slug] as const,
  alignmentTargets: (ws: string, id: string) => ["ws", ws, "project", id, "geo", "alignment-targets"] as const,
  alignment: (ws: string, alignmentId: string) => ["ws", ws, "alignment", alignmentId] as const,
  auxAudit: (ws: string, id: string) => ["ws", ws, "project", id, "aux", "audit"] as const,
  auxPreview: (ws: string, id: string) => ["ws", ws, "project", id, "aux", "preview"] as const,
  auxFindings: (ws: string, id: string) => ["ws", ws, "project", id, "aux", "findings"] as const,
  verification: (ws: string, id: string) => ["ws", ws, "project", id, "verification"] as const,
  topics: (ws: string, id: string) => ["ws", ws, "project", id, "topics"] as const,
  rendering: (ws: string, id: string) => ["ws", ws, "project", id, "rendering"] as const,
  /** STORY-176: GET /v1/projects/{id}/benchmark. Category-relative values move at the nightly update, so a changed category invalidates it. */
  benchmark: (ws: string, id: string) => ["ws", ws, "project", id, "benchmark"] as const,
  discovery: (ws: string, id: string) => ["ws", ws, "project", id, "discovery"] as const,
  liveRuns: (ws: string) => ["ws", ws, "live-runs"] as const,
  /** STORY-031: GET /v1/engines/status. The body is global, but the key is workspace-scoped like every other, so a switch re-reads it. */
  engineStatus: (ws: string) => ["ws", ws, "engine-status"] as const,
  /** STORY-090: GET /v1/projects/{id}/engine-health; the prefix without an id is every project's, for the engine.degraded invalidation. */
  engineHealth: (ws: string, id?: string) => (id ? (["ws", ws, "engine-health", id] as const) : (["ws", ws, "engine-health"] as const)),
  run: (ws: string, runId: string) => ["ws", ws, "run", runId] as const,
  /** Decision 95a: one prompt-generation pass, polled until it settles. Never cached past the screen that asked for it. */
  promptGeneration: (ws: string, id: string, generationId: string) => ["ws", ws, "project", id, "prompt-generation", generationId] as const,
  prompts: (ws: string, id: string) => ["ws", ws, "project", id, "prompts"] as const,
  activationQuote: (ws: string, id: string, ids: readonly string[]) => ["ws", ws, "project", id, "activation-quote", [...ids].sort().join(",")] as const,
  matrix: (ws: string, id: string, f?: object) => (f ? (["ws", ws, "project", id, "matrix", f] as const) : (["ws", ws, "project", id, "matrix"] as const)),
  result: (ws: string, resultId: string) => ["ws", ws, "result", resultId] as const,
  displacements: (ws: string, id: string, filters?: { kind: string; includeDismissed: boolean }) => (filters ? (["ws", ws, "project", id, "displacements", filters] as const) : (["ws", ws, "project", id, "displacements"] as const)),
  competitors: (ws: string, id: string, f?: object) => (f ? (["ws", ws, "project", id, "competitors", f] as const) : (["ws", ws, "project", id, "competitors"] as const)),
  sources: (ws: string, id: string, tf?: string) => (tf ? (["ws", ws, "project", id, "sources", tf] as const) : (["ws", ws, "project", id, "sources"] as const)),
  playbook: (ws: string, id: string, domain: string) => ["ws", ws, "project", id, "playbook", domain] as const,
  tasks: (ws: string, id: string) => ["ws", ws, "project", id, "tasks"] as const,
  goals: (ws: string, id: string) => ["ws", ws, "project", id, "goals"] as const,
  taskEvents: (ws: string, taskId: string) => ["ws", ws, "task", taskId, "events"] as const,
  members: (ws: string) => ["ws", ws, "members"] as const,
  themes: (ws: string) => ["ws", ws, "themes"] as const,
  methodology: (ws: string, id: string, tf: string) => ["ws", ws, "project", id, "methodology", tf] as const,
  shareTokens: (ws: string) => ["ws", ws, "share-tokens"] as const,
  shareViews: (ws: string, id: string) => ["ws", ws, "share-tokens", id, "views"] as const,
  schedules: (ws: string) => ["ws", ws, "scheduled-reports"] as const,
  attributionConfig: (ws: string, id: string) => ["ws", ws, "project", id, "attribution", "config"] as const,
  attribution: (ws: string, id: string, tf: string) => ["ws", ws, "project", id, "attribution", tf] as const,
  gscConnection: (ws: string, id: string) => ["ws", ws, "project", id, "gsc", "connection"] as const,
  gscCorrelation: (ws: string, id: string, tf: string) => ["ws", ws, "project", id, "gsc", tf] as const,
  gscCandidates: (ws: string, id: string, tf: string) => ["ws", ws, "project", id, "gsc", "candidates", tf] as const,
};

/** staleTime per surface (ui-ux §2). */
export const STALE = {
  scorecards: 60_000,
  matrix: 30_000,
  growthMap: 120_000,
  summary: 60_000,
  session: 300_000,
  publicPlans: 300_000, // STORY-103: GET /v1/public/plans is `Cache-Control: public, max-age=300`
  businessCategories: 3_600_000, // STORY-189: a fixed taxonomy, the same for everyone; it changes only with a release
  benchmark: 300_000, // STORY-176: category aggregates move at the nightly update; a category change invalidates the key. A builder's choice, not a figure in ui-ux §2.
  toolCatalog: 300_000, // STORY-095: what a plan includes changes only with a plan change, which resets the cache; a builder's choice, not a figure in ui-ux §2
  tasks: 0, // the task list is kept current by realtime event invalidation, never by age
  wallet: Infinity, // kept current by response headers and realtime events, never polled (NFR-UI-09)
  engineStatus: 30_000, // STORY-031: the API's own `Cache-Control: private, max-age=30`; engine.degraded re-reads it sooner
} as const;

/** While the socket is down (connection === "polling") active stale queries are refetched at this cadence (STORY-086 Query AC5).
 * 30 s is a builder's choice, NOT a figure in ui-ux §2 or the story: it equals the shortest surface staleTime (prompt matrix), so a
 * degraded session never refetches faster than a healthy one would. Needs recording in ui-ux §2 (owner decision pending). */
export const POLL_MS = 30_000;
