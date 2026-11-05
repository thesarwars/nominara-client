/**
 * The Visibility Scan as nominara-api serves it (STORY-079) -> the view types the Tools UI renders (lib/api/pending.ts).
 * Pure functions, no I/O.
 *
 * Two wire shapes, both declared locally because the generated client types the stream's terminal event only:
 *  - `scan.engine_result` on the SSE stream, and the same rows inside a stored snapshot (contracts/tools/visibility-scan.schema.ts);
 *  - the stored snapshot itself (`tool_runs.result_json`, `schema_version: 1`).
 * Nothing is invented: a null stays null (a citation whose host is unknown is neither foreign nor owned, an absent sentiment is
 * not "neutral"), and the disclaimers are the snapshot's own strings, never composed here.
 */
import type { ConvertPrefill, ScanAggregate, ScanEngineResult, ToolResult } from "@/lib/api/pending";

export interface WireScanEngine {
  engine: string;
  cache_layer: "l1" | "l2" | "none";
  captured_at: string;
  latency_ms: number;
  brand_present: boolean;
  rank_position: number | null;
  sov: number;
  sentiment: { label: "positive" | "neutral" | "negative" | "absent"; score: number | null };
  citations: { slot: number; domain: string | null; is_owned: boolean | null }[];
  excerpt: string;
  age_ms: number;
  estimated: true;
}

export interface WireEngineFailure {
  engine: string;
  code: string;
  reason: string;
}

export interface WireScanCompleted {
  tool_run_id: string;
  status: "completed" | "partial" | "failed" | "running";
  duration_ms: number;
  aggregate: {
    sov_estimate: number | null;
    citation_count: number | null;
    owned_citation_count: number | null;
    sentiment_label: "positive" | "neutral" | "negative" | "absent" | null;
    brand_present: boolean | null;
    engines_succeeded: string[];
    engines_failed: string[];
    estimated_fields: string[];
  };
  engine_failures: WireEngineFailure[];
  settled: boolean;
  /** null = not final (the stream ended before the worker settled the run): unknown, never 0. */
  credits: { charged: number | null; refunded: number | null };
  deadline_reached: boolean;
  not_tracked: true;
  did_not_check: string;
  sample_statement: string;
  convert_cta: { endpoint: string; prefill: { project_name: string | null; root_url: string | null; prompts: string[]; competitors: string[] } } | null;
}

/** The stored snapshot (`result_json`) of a scan. */
export interface WireScanSnapshot {
  schema_version: 1;
  sample_statement: string;
  one_sample_per_engine: true;
  engines: WireScanEngine[];
  engine_failures: WireEngineFailure[];
  competitors: string[];
  deadline_reached: boolean;
}

export function isScanSnapshot(r: unknown): r is WireScanSnapshot {
  return typeof r === "object" && r !== null && (r as { schema_version?: unknown }).schema_version === 1 && Array.isArray((r as { engines?: unknown }).engines);
}

const sentiment = (s: WireScanEngine["sentiment"]): ScanEngineResult["sentiment"] => (s.label === "absent" || s.score === null ? null : { label: s.label, score: s.score });

export function scanEngineView(w: WireScanEngine): ScanEngineResult {
  return {
    engine: w.engine,
    status: "ok",
    error: null,
    cache_layer: w.cache_layer === "none" ? "live" : w.cache_layer,
    captured_at: w.captured_at,
    latency_ms: w.latency_ms,
    brand_present: w.brand_present,
    rank_position: w.rank_position,
    sov: w.sov,
    sentiment: sentiment(w.sentiment),
    citations: w.citations,
    excerpt: w.excerpt,
    age_ms: w.age_ms,
  };
}

export const failedEngineView = (f: WireEngineFailure): ScanEngineResult => ({ engine: f.engine, status: "failed", error: f.reason, cache_layer: null, captured_at: null, latency_ms: null, brand_present: null, rank_position: null, sov: null, sentiment: null, citations: [], excerpt: null });

/** Derived from the answered rows only; null when nothing answered (absence is not zero). */
function topDomains(rows: ScanEngineResult[]): string[] {
  const counts = new Map<string, number>();
  for (const r of rows) for (const c of r.citations) if (c.domain) counts.set(c.domain, (counts.get(c.domain) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([d]) => d);
}

export function aggregateView(a: WireScanCompleted["aggregate"], rows: ScanEngineResult[]): ScanAggregate {
  const ranks = rows.flatMap((r) => (r.rank_position === null ? [] : [r.rank_position]));
  return {
    sov_estimate: a.sov_estimate,
    citation_count: a.citation_count,
    owned_citation_count: a.owned_citation_count,
    sentiment_label: a.sentiment_label === "absent" ? null : a.sentiment_label,
    brand_present: a.brand_present,
    best_rank: ranks.length ? Math.min(...ranks) : null,
    top_domains: topDomains(rows),
    engines_succeeded: a.engines_succeeded,
    engines_failed: a.engines_failed,
  };
}

/** A stored scan -> the ToolResult the surfaces render. `head` is the run row (inputs, headline, prefill) the snapshot omits. */
export function scanResultView(
  snap: WireScanSnapshot,
  head: { brand: string | null; url: string | null; query: string | null; duration_ms: number | null; headline: { sov_estimate: number | null; citation_count: number | null; sentiment: WireScanCompleted["aggregate"]["sentiment_label"]; brand_present: boolean | null }; succeeded: string[]; failed: string[]; prefill: ConvertPrefill },
): ToolResult {
  const answered = snap.engines.map(scanEngineView);
  const rows = [...answered, ...snap.engine_failures.map(failedEngineView)];
  return {
    tool_key: "visibility_scan",
    brand: head.brand ?? "",
    url: head.url,
    query: head.query ?? "",
    engines: rows,
    aggregate: aggregateView({ sov_estimate: head.headline.sov_estimate, citation_count: head.headline.citation_count, owned_citation_count: answered.length ? answered.reduce((n, r) => n + r.citations.filter((c) => c.is_owned === true).length, 0) : null, sentiment_label: head.headline.sentiment, brand_present: head.headline.brand_present, engines_succeeded: head.succeeded, engines_failed: head.failed, estimated_fields: [] }, answered),
    duration_ms: head.duration_ms ?? 0,
    prefill: head.prefill,
  };
}
