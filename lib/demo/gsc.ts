/** DEMO ONLY. Search Console per project (STORY-115): classic report only; AI-surface impressions are unknown (null), never 0 (decision 84). */
import type { GscConnection, GscCorrelation, GscPromptCandidates } from "@/lib/api/contract";
import { attributionOf } from "./attribution";
import { DAY, hash, isoDay } from "./random";
import { state, type DemoProject } from "./state";

type Conn = { id: string; property: string; type: "domain" | "url_prefix"; health: GscConnection["health_status"]; createdAt: string; syncedAt: number | null };
type Ext = DemoProject & { gsc?: Conn | null };

const idOf = (p: DemoProject) => `gc_${(hash(p.id) >>> 0).toString(36)}`;

/** HubSpot ships connected and synced three days ago; every other project starts unconnected. */
export function gscOf(p: DemoProject): Conn | null {
  const e = p as Ext;
  if (e.gsc === undefined) e.gsc = p.slug === "hubspot-crm" ? { id: idOf(p), property: `sc-domain:${p.rootDomain}`, type: "domain", health: "healthy", createdAt: new Date((p.lastRunAt ?? Date.now()) - 60 * DAY).toISOString(), syncedAt: (p.lastRunAt ?? Date.now()) - 3 * DAY } : null;
  return e.gsc;
}

export const gscConnected = (p: DemoProject) => gscOf(p) !== null;

/** The property must belong to the project's domain (FR-GSC-01b). */
export function propertyMatches(property: string, rootDomain: string): "domain" | "url_prefix" | null {
  const d = rootDomain.toLowerCase();
  if (/^sc-domain:/i.test(property)) return property.slice(10).toLowerCase() === d ? "domain" : null;
  try {
    const u = new URL(property);
    return u.protocol === "https:" && (u.hostname === d || u.hostname.endsWith(`.${d}`)) ? "url_prefix" : null;
  } catch {
    return null;
  }
}

export function connect(p: DemoProject, property: string, type: "domain" | "url_prefix"): void {
  (p as Ext).gsc = { id: idOf(p), property, type, health: "unknown", createdAt: new Date().toISOString(), syncedAt: null };
}

export function disconnect(p: DemoProject): void {
  (p as Ext).gsc = null;
}

export function findConnection(workspaceId: string, id: string): { p: DemoProject; c: Conn } | null {
  for (const p of state().projects.values()) {
    const c = p.workspaceId === workspaceId ? gscOf(p) : null;
    if (c && c.id === id) return { p, c };
  }
  return null;
}

export function connectionView(p: DemoProject, c: Conn): GscConnection {
  return {
    id: c.id,
    project_id: p.id,
    property_url: c.property,
    property_type: c.type,
    health_status: c.health,
    last_error: null,
    last_sync_date: c.syncedAt ? isoDay(c.syncedAt) : null,
    last_sync_at: c.syncedAt ? new Date(c.syncedAt).toISOString() : null,
    backfill_completed: c.syncedAt !== null,
    frontier_note: FRONTIER_NOTE,
    created_at: c.createdAt,
  };
}

export const queueSync = (c: Conn) => {
  c.syncedAt = Date.now();
  if (c.health === "unknown") c.health = "healthy";
};

const FRONTIER_NOTE = "Google reports with a lag of a few days. The newest days are not in these figures, so a comparison with today understates them.";

export function correlationOf(p: DemoProject, timeframe: string): GscCorrelation {
  const days = (timeframe === "7d" ? 7 : timeframe === "90d" ? 90 : 30) as 7 | 30 | 90;
  const c = gscOf(p);
  if (!c) return { connected: false, health_status: null, window_days: days, window_start: null, window_end: null, frontier: null, frontier_note: FRONTIER_NOTE, signals: [], independence_note: INDEPENDENCE, correlation_note: CORRELATION, pages: [], search_queries: [] };
  const frontier = c.syncedAt ? isoDay(c.syncedAt) : null;
  const end = c.syncedAt ?? Date.now();
  const rows = attributionOf(p, timeframe).rows;
  return {
    connected: true,
    health_status: c.health,
    window_days: days,
    window_start: isoDay(end - days * DAY),
    window_end: frontier,
    frontier,
    frontier_note: FRONTIER_NOTE,
    signals: [
      { key: "citations", label: "Citations", source: "Nominara tracked answers", frontier: isoDay(p.lastRunAt ?? Date.now()), limits: "Counts the answers Nominara captured for your tracked prompts, not every answer an engine gave." },
      { key: "ai_surface_impressions", label: "AI-surface impressions", source: "Google Search Console", frontier, limits: "Impressions only, not visits. Unknown for now: the AI-surface report is not read yet." },
      { key: "ai_sessions", label: "AI sessions", source: "Nominara beacon", frontier: isoDay(p.lastRunAt ?? Date.now()), limits: "A floor: sessions with a stripped referrer are not counted." },
    ],
    independence_note: INDEPENDENCE,
    correlation_note: CORRELATION,
    pages: rows.map((r) => ({ url: r.url, citations: r.citations, gsc_ai_impressions: null, ai_sessions: r.ai_sessions })),
    search_queries: [
      { query: "best crm for small business", report: "classic", label: "Search query, not an AI prompt", impressions: 4200, clicks: 130, match: { prompt_id: "00000000-0000-4000-8000-000000000001", prompt_text: "What is the best CRM for a small business?", method: "trigram", confidence: 0.71, exact: false, low_confidence: false } },
      { query: "crm", report: "classic", label: "Search query, not an AI prompt", impressions: 18000, clicks: 240, match: { prompt_id: "00000000-0000-4000-8000-000000000002", prompt_text: "Which CRM should I buy?", method: "trigram", confidence: 0.38, exact: false, low_confidence: true } },
      { query: "acme login", report: "classic", label: "Search query, not an AI prompt", impressions: 300, clicks: 190, match: null },
    ],
  };
}

const INDEPENDENCE = "Three independent measurements: how often answers cite a page, what Google reports for its own surfaces, and the visits our beacon counted. None of them answers the outcome question alone.";
const CORRELATION = "These figures can move together or apart. Viewing them side by side does not show that one moved the other.";

/** The classic report's queries as prompt candidates (STORY-115 AC11): the same measured queries the correlation lists, offered with the API's label and no volume estimate. */
export function promptCandidatesOf(p: DemoProject, timeframe: string): GscPromptCandidates {
  const c = correlationOf(p, timeframe);
  return {
    connected: c.connected,
    health_status: c.health_status,
    window_days: c.window_days,
    window_start: c.window_start,
    window_end: c.window_end,
    frontier: c.frontier,
    frontier_note: c.frontier_note,
    limits_note: "Only queries Google reports to Search Console; anonymised queries are not included.",
    candidates: c.connected ? (c.search_queries ?? []).map((q) => ({ text: q.query, source: "gsc_query" as const, report: "classic" as const, label: "real Google query" as const, impressions: q.impressions, clicks: q.clicks })) : [],
  };
}
