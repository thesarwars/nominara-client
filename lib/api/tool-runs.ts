/**
 * The tool-run timeline as nominara-api serves it (STORY-078) -> the view types the Tools UI renders (pending.ts).
 * Pure functions, no I/O: lib/api/tools.ts calls the typed client and maps here.
 *
 * The contract has no `title`, no `input_key` and no typed `result`; those are derived or carried as below.
 * `result` is an open record in the contract (its per-tool shape is not published yet), so it is read as the
 * ToolResult the UI already renders. The prefill always comes from `conversion.prefill`, the server's own.
 */
import type { ApiToolRun, ApiToolRunDetail } from "./contract";
import type { ToolResult, ToolRun, ToolRunDetail } from "./pending";
import { isScanSnapshot, scanResultView } from "@/lib/tools/scan-wire";

const LABEL: Record<ApiToolRun["tool_key"], string> = {
  visibility_scan: "Visibility Scan",
  prompt_research: "Prompt Research",
  competitor_finder: "Competitor Finder",
  aux_audit: "AUX Audit",
  schema_builder: "Schema Builder",
  compare_runs: "Compare Runs",
};

function host(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function toolRunTitle(r: Pick<ApiToolRun, "tool_key" | "inputs">): string {
  const { inputs } = r;
  const subject = inputs.brand_name ?? host(inputs.target_url) ?? host(inputs.brand_url);
  const query = inputs.query_text ?? (inputs.prompt_texts?.length ? `${inputs.prompt_texts.length} prompt${inputs.prompt_texts.length === 1 ? "" : "s"}` : null);
  const q = query ? `“${query}”` : null;
  return [LABEL[r.tool_key], [subject, q].filter(Boolean).join(" · ")].filter(Boolean).join(" — ");
}

/** The key Compare Runs groups on: two runs of one tool with the same input. Derived — the contract carries no such field. */
export function toolRunInputKey(r: Pick<ApiToolRun, "tool_key" | "inputs">): string {
  const i = r.inputs;
  return [r.tool_key, i.brand_name, i.target_url ?? i.brand_url, i.query_text, ...(i.prompt_texts ?? [])].map((x) => (x ?? "").trim().toLowerCase()).join("|");
}

export function toolRunView(r: ApiToolRun): ToolRun {
  return {
    tool_run_id: r.id,
    tool_key: r.tool_key,
    title: toolRunTitle(r),
    status: r.status,
    credits_charged: r.credits_charged,
    created_at: r.created_at,
    pinned: r.pinned,
    brand: r.inputs.brand_name,
    input_key: toolRunInputKey(r),
    expired: r.expired ? { removed_at: r.expired.removed_at, summary: r.expired.summary } : null,
    headline: { sov_estimate: r.headline.sov_estimate, citation_count: r.headline.citation_count, aux_score: r.headline.aux_score, entities_found: r.headline.entities_found, pages_scanned: r.headline.pages_scanned },
  };
}

export function toolRunDetailView(d: ApiToolRunDetail): ToolRunDetail {
  const prefill = { ...d.conversion.prefill, project_name: d.conversion.prefill.project_name ?? "" };
  // A stored scan is the STORY-079 snapshot; every other tool's `result` is still an open record read as the view the UI renders.
  const snapshot = d.tool_key === "visibility_scan" && isScanSnapshot(d.result) ? d.result : null;
  const result = snapshot
    ? scanResultView(snapshot, { brand: d.inputs.brand_name, url: d.inputs.brand_url, query: d.inputs.query_text, duration_ms: d.duration_ms, headline: { sov_estimate: d.headline.sov_estimate, citation_count: d.headline.citation_count, sentiment: d.headline.sentiment_label, brand_present: d.headline.brand_present }, succeeded: d.engines_succeeded, failed: d.engines_failed, prefill })
    : ({ tool_key: d.tool_key, ...(d.result ?? {}), prefill } as unknown as ToolResult);
  // Only a RUNNING run with no result and no expiry is settling (the stream can end before the worker writes it). A terminal run with no result
  // (abandoned enqueue, job failed on its last attempt) is final and refunded: it renders from its own fields, never as pending.
  const noResult = !d.expired && (d.result === null || d.result === undefined);
  const settling = noResult && d.status === "running";
  return {
    ...toolRunView(d),
    settling,
    noResult: noResult && !settling,
    engines: d.engines_succeeded,
    engines_failed: d.engines_failed,
    error_code: d.error_code,
    // STORY-095 AC9: all three notes are the snapshot's own: the API stores `not_tracked_note` and `did_not_check` with the run and serves them in `presentation` (a run stored before that reads the build's wording).
    notes: [d.presentation.not_tracked_note, d.presentation.did_not_check, snapshot?.sample_statement].filter((n): n is string => !!n),
    expires_at: d.expires_at,
    converted_project_id: d.converted_project_id,
    expired: d.expired ? { removed_at: d.expired.removed_at, summary: d.expired.summary } : null,
    result,
  };
}
