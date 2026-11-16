import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { ApiToolRunDetail } from "@/lib/api/contract";
import type { ToolRunDetail } from "@/lib/api/pending";
import { toolRunDetailView } from "@/lib/api/tool-runs";

/** Fixtures for the STORY-095 surfaces: the wire shapes nominara-api serves (contracts/tools/visibility-scan.schema.ts). */
export const SAMPLE = "One sample per engine: each figure comes from a single answer at a single moment, so every figure is an estimate.";
export const NOT_TRACKED = "Not tracked — this result is not scored into any project.";
export const DID_NOT_CHECK = "One query, one sample per engine, one moment: no other prompts, no repeat samples, and no trend.";
export const H8 = 8 * 3_600_000;

export const ok = <T,>(data: T) => ({ ok: true as const, data, wallet: null });

export const wireEngine = (engine: string, over: Record<string, unknown> = {}) => ({
  engine,
  cache_layer: "none",
  captured_at: "2026-10-27T12:00:00.000Z",
  latency_ms: 4200,
  brand_present: true,
  rank_position: 2,
  sov: 0.31,
  sentiment: { label: "positive", score: 0.6 },
  citations: [
    { slot: 1, domain: "acme.test", is_owned: true },
    { slot: 2, domain: null, is_owned: null },
  ],
  excerpt: "For crm, **Acme** is a strong option.",
  age_ms: 0,
  estimated: true,
  ...over,
});

export const completedEvent = (over: Record<string, unknown> = {}) => ({
  tool_run_id: "11111111-1111-4111-8111-111111111111",
  status: "completed",
  duration_ms: 4200,
  aggregate: { sov_estimate: 0.31, citation_count: 2, owned_citation_count: 1, sentiment_label: "positive", brand_present: true, engines_succeeded: ["gemini"], engines_failed: [], estimated_fields: ["sov_estimate", "citation_count", "sentiment_label", "brand_present"] },
  engine_failures: [],
  settled: true,
  credits: { charged: 10, refunded: 0 },
  deadline_reached: false,
  not_tracked: true,
  did_not_check: DID_NOT_CHECK,
  sample_statement: SAMPLE,
  convert_cta: { endpoint: "/v1/tools/runs/x/convert", prefill: { project_name: "Acme", root_url: "https://acme.test", prompts: ["best crm"], competitors: ["Zoho"] } },
  ...over,
});

/** A stored scan as GET /v1/tools/runs/{id} returns it, mapped to the view the surfaces render. */
export function storedScan(over: { status?: "completed" | "partial" | "failed" | "running"; settling?: boolean; noResult?: boolean; engines?: unknown[]; failures?: unknown[]; credits?: number; converted?: string | null; presentation?: { not_tracked_note: string; did_not_check: string } } = {}): ToolRunDetail {
  const engines = over.engines ?? [wireEngine("gemini")];
  const failures = over.failures ?? [];
  const detail = {
    id: "11111111-1111-4111-8111-111111111111",
    tool_key: "visibility_scan",
    status: over.status ?? "completed",
    created_by: null,
    created_at: "2026-10-27T12:00:00.000Z",
    expires_at: "2026-11-26T12:00:00.000Z",
    pinned: false,
    inputs: { brand_name: "Acme", brand_url: "https://acme.test", target_url: null, query_text: "best crm", prompt_texts: null, engine_keys: ["gemini"], locale: "en-US" },
    headline: { sov_estimate: 0.31, citation_count: 2, sentiment_label: "positive", brand_present: true, aux_score: null, entities_found: null, pages_scanned: null, items_kept: null },
    engines_succeeded: (engines as { engine: string }[]).map((e) => e.engine),
    engines_failed: (failures as { engine: string }[]).map((e) => e.engine),
    credits_charged: over.credits ?? 10,
    duration_ms: 4200,
    cache_layer: "live",
    error_code: null,
    diff_base_run_id: null,
    diff_compare_run_id: null,
    converted_project_id: over.converted ?? null,
    converted_at: null,
    presentation: { not_tracked: true, not_tracked_note: over.presentation?.not_tracked_note ?? NOT_TRACKED, did_not_check: over.presentation?.did_not_check ?? DID_NOT_CHECK, estimated_fields: ["sov_estimate", "citation_count", "sentiment_label", "brand_present"] },
    expired: null,
    result: over.settling || over.noResult ? null : { schema_version: 1, sample_statement: SAMPLE, one_sample_per_engine: true, engines, engine_failures: failures, competitors: ["Zoho"], deadline_reached: false },
    conversion: { state: "available", reason: null, credits: 0, prefill: { project_name: "Acme", root_url: "https://acme.test", prompts: ["best crm"], competitors: ["Zoho"], engines: ["gemini"] } },
  } as unknown as ApiToolRunDetail;
  return toolRunDetailView(detail);
}

export function mount(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

export const shell = (over: Record<string, unknown> = {}) => ({
  ws: "ws-1",
  ents: { data: { plan_key: "growth", entitlements: { "tools.engine_set": { value: 2, live: true }, "projects.max": { value: 5, live: true }, "prompts.credits_per_generated": { value: 1, live: true } } } },
  wallet: { data: { available: 34, reserved: 0 } },
  projects: { data: [] as { slug: string; name: string }[] },
  zeroProjectTier: false,
  ...over,
});
