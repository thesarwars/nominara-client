import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SchemaBuilder } from "@/components/tools/SchemaBuilder";
import { SchemaUrlResultView } from "@/components/tools/SchemaUrlResult";
import { RunResult } from "@/components/tools/RunResult";
import { toolRunDetailView } from "@/lib/api/tool-runs";
import type { ApiToolRunDetail } from "@/lib/api/contract";
import { mount, ok } from "./helpers/story-095";

// STORY-083 AC5 (decision 82): the URL option, asynchronous and free. Shapes read from nominara-api contracts/tools/schema-builder-url.schema.ts:
// the start answers 202 with a running run; the result is read from GET /v1/tools/runs/{id} as state pending | checked | unreachable.
const t = vi.hoisted(() => ({ start: vi.fn(), get: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/lib/api/tools", () => ({ saveSchemaFindings: (...a: unknown[]) => t.save(...a), startSchemaBuilderUrlCheck: (...a: unknown[]) => t.start(...a), getToolRun: (...a: unknown[]) => t.get(...a) }));

const ID = "11111111-1111-4111-8111-111111111111";
const accepted = { tool_run_id: ID, tool_key: "schema_builder", mode: "check", source: "url", status: "running", credits_charged: 0, poll: `/v1/tools/runs/${ID}` };
const finding = { consequence: "Engines can name you but cannot show your price", title: "Price missing", rule_code: "AUX-R-012", severity: "high", position: { line: 3, column: 5 }, field: "offers.price" };
const checked = (over: Record<string, unknown> = {}) => ({ schema_version: 1, source: "url", state: "checked", mode: "check", entity_type: null, vocab_version: "aux-rules@1", rules_evaluated: 8, page_truncated: false, findings: [finding], findings_omitted: 0, ...over });
const run = (result: unknown, over: Record<string, unknown> = {}) => ok({ tool_run_id: ID, tool_key: "schema_builder", status: "completed", error_code: null, result: { tool_key: "schema_builder", ...(result as object) }, notes: [], ...over });

const openUrl = () => {
  mount(<SchemaBuilder />);
  fireEvent.click(screen.getByRole("tab", { name: "Check" }));
};
const check = (url = "https://acme.test/pricing") => {
  fireEvent.change(screen.getByLabelText(/page url/i), { target: { value: url } });
  fireEvent.click(screen.getByRole("button", { name: /check page — free/i }));
};

beforeEach(() => {
  t.start.mockResolvedValue(ok(accepted));
  t.get.mockResolvedValue(run(checked()));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("STORY-083 AC5 Schema Builder URL mode", () => {
  it("STORY-083 AC5 (82): the URL option is shown on the Check tab, free, beside the paste path", () => {
    openUrl();
    expect(document.querySelector('input[type="url"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: /check page — free/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Paste JSON-LD/)).toBeTruthy();
  });

  it("STORY-083 AC5: starting a check sends the url with an Idempotency-Key and charges nothing", async () => {
    openUrl();
    check();
    await waitFor(() => expect(t.start).toHaveBeenCalledTimes(1));
    expect(t.start.mock.calls[0]![0]).toBe("https://acme.test/pricing");
    expect(t.start.mock.calls[0]![1]).toMatch(/^schema-url-/);
    expect(screen.queryByText(/credit/i, { selector: "button" })).toBeNull();
  });

  it("STORY-083 AC5: while the run is pending the screen shows a skeleton and says it is checking, then the checked result with its parse position", async () => {
    t.get.mockResolvedValueOnce(run({ schema_version: 1, source: "url", state: "pending" }, { status: "running" }));
    openUrl();
    check();
    expect(await screen.findByText(/checking the page/i)).toBeInTheDocument();
    expect(await screen.findByText(/Engines can name you but cannot show your price/, undefined, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.getByText(/line 3, column 5/)).toBeInTheDocument();
    expect(screen.queryByText(/checking the page/i)).toBeNull();
  }, 15000);

  it("STORY-083 AC5: page_truncated true is said in words, and false says nothing of it", async () => {
    t.get.mockResolvedValue(run(checked({ page_truncated: true })));
    openUrl();
    check();
    expect(await screen.findByText(/cut at the size limit/i)).toBeInTheDocument();
    expect(screen.getByText(/missing may be an artefact of the cut/i)).toBeInTheDocument();
    cleanup();
    t.get.mockResolvedValue(run(checked({ page_truncated: false })));
    openUrl();
    check();
    await screen.findByText(/Engines can name you but cannot show your price/);
    expect(screen.queryByText(/cut at the size limit/i)).toBeNull();
  });

  it("STORY-083 AC5: an unreachable page is a failed run in plain words, and never reads as 'no problems'", async () => {
    t.get.mockResolvedValue(run({ schema_version: 1, source: "url", state: "unreachable", reason: "http_error" }, { status: "failed", error_code: "page_unreachable" }));
    openUrl();
    check();
    expect(await screen.findByText(/the page answered with an error/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing was checked/i)).toBeInTheDocument();
    expect(screen.queryByText(/no structured-data problems/i)).toBeNull();
  });

  it("STORY-083 AC5: a run that failed for its own reasons says the check itself failed and that nothing was charged", async () => {
    t.get.mockResolvedValue(run({ schema_version: 1, source: "url", state: "unreachable", reason: "unreachable" }, { status: "failed", error_code: "schema_builder_job_failed" }));
    openUrl();
    check();
    expect(await screen.findByText(/the check itself failed/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing was charged/i)).toBeInTheDocument();
  });

  it("STORY-083 AC5: a refused start (an address that cannot be checked) shows the server's reason and starts no poll", async () => {
    t.start.mockResolvedValue({ ok: false, status: 422, error: { code: "unsafe_target", message: "That address cannot be checked.", request_id: "r" }, wallet: null });
    openUrl();
    check("http://10.0.0.1/");
    expect(await screen.findByRole("alert")).toHaveTextContent("That address cannot be checked.");
    expect(t.get).not.toHaveBeenCalled();
  });

  it("STORY-083 AC5: a retry of the same url reuses its Idempotency-Key; a different url gets a new one", async () => {
    t.start.mockResolvedValueOnce({ ok: false, status: 503, error: { code: "degraded", message: "down", request_id: "r" }, wallet: null });
    openUrl();
    check("https://acme.test/a");
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: /check page — free/i }));
    await waitFor(() => expect(t.start).toHaveBeenCalledTimes(2));
    expect(t.start.mock.calls[1]![1]).toBe(t.start.mock.calls[0]![1]);
    check("https://acme.test/b");
    await waitFor(() => expect(t.start).toHaveBeenCalledTimes(3));
    expect(t.start.mock.calls[2]![1]).not.toBe(t.start.mock.calls[0]![1]);
  });

  it("STORY-083 AC5: re-checking the same url after a settled result is a new request with a new Idempotency-Key", async () => {
    openUrl();
    check("https://acme.test/a");
    await waitFor(() => expect(t.start).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: /check page — free/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /check page — free/i }));
    await waitFor(() => expect(t.start).toHaveBeenCalledTimes(2));
    expect(t.start.mock.calls[1]![1]).not.toBe(t.start.mock.calls[0]![1]);
  });

  it("STORY-083 AC5: a run still pending after 90 seconds says so and points to the history, instead of spinning for ever", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Timer callbacks set React state: advance inside act() so the render is flushed before each assertion, not left to the scheduler.
    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    try {
      t.get.mockResolvedValue(run({ schema_version: 1, source: "url", state: "pending" }, { status: "running" }));
      openUrl();
      check();
      await advance(1_000);
      expect(screen.getByText(/checking the page/i)).toBeInTheDocument();
      await advance(91_000);
      expect(screen.getByText(/taking longer than usual/i)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /tool history/i })).toHaveAttribute("href", `/tools/runs/${ID}`);
      const calls = t.get.mock.calls.length;
      await advance(10_000);
      expect(t.get.mock.calls.length).toBe(calls); // polling stopped at the ceiling
    } finally {
      vi.useRealTimers();
    }
  });

  it("STORY-083 AC5: a bad address is refused in the field before any request", () => {
    openUrl();
    fireEvent.change(screen.getByLabelText(/page url/i), { target: { value: "not a url" } });
    expect(screen.getByRole("button", { name: /check page — free/i })).toBeDisabled();
    expect(t.start).not.toHaveBeenCalled();
  });
});

describe("STORY-083 AC5 stored URL run view", () => {
  const view = (result: object, status = "completed", errorCode: string | null = null) => mount(<SchemaUrlResultView result={result as never} status={status as never} errorCode={errorCode} runId={ID} />);

  it("STORY-083 AC5: a checked result states the page, the rules run, omitted findings and a clean page without overclaiming", () => {
    view(checked({ findings: [], rules_evaluated: 8, findings_omitted: 0 }));
    expect(screen.getByText(/no structured-data problems were found/i)).toBeInTheDocument();
    expect(screen.getByText(/8 rules ran/i)).toBeInTheDocument();
    cleanup();
    view(checked({ findings_omitted: 4 }));
    expect(screen.getByText(/4 more findings are not shown/i)).toBeInTheDocument();
  });

  it("STORY-083 AC5: zero rules run is not shown as 'no problems'", () => {
    view(checked({ findings: [], rules_evaluated: 0 }));
    expect(screen.queryByText(/no structured-data problems/i)).toBeNull();
    expect(screen.getByText(/no rules ran/i)).toBeInTheDocument();
  });

  it("STORY-083 AC5: each unreachable reason is worded", () => {
    const words: Record<string, RegExp> = { refused: /refused/i, unreachable: /could not be reached/i, http_error: /answered with an error/i, not_html: /did not return a web page/i };
    for (const [reason, re] of Object.entries(words)) {
      view({ schema_version: 1, source: "url", state: "unreachable", reason }, "failed", "page_unreachable");
      expect(within(screen.getByRole("status")).getByText(re)).toBeInTheDocument();
      cleanup();
    }
  });
});

describe("STORY-083 AC5 history", () => {
  it("STORY-083 AC5: a stored URL-mode run reopened from the history is read as a page check, not as 'checked in the browser'", () => {
    const detail = {
      id: ID, tool_key: "schema_builder", status: "completed", created_by: null, created_at: "2026-10-27T12:00:00.000Z", expires_at: "2026-11-26T12:00:00.000Z", pinned: false,
      inputs: { brand_name: null, brand_url: null, target_url: "https://acme.test/pricing", query_text: null, prompt_texts: null, engine_keys: [], locale: "en-US" },
      headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: null, pages_scanned: null, items_kept: null },
      engines_succeeded: [], engines_failed: [], credits_charged: 0, duration_ms: null, cache_layer: "live", error_code: null, diff_base_run_id: null, diff_compare_run_id: null, converted_project_id: null, converted_at: null,
      presentation: { not_tracked: true, not_tracked_note: "Not tracked.", did_not_check: "One page only.", estimated_fields: [] }, expired: null,
      result: checked({ page_truncated: true }), conversion: { state: "unavailable", reason: "no_url", credits: 0, prefill: { project_name: null, root_url: null, prompts: [], competitors: [] } },
    } as unknown as ApiToolRunDetail;
    mount(<RunResult run={toolRunDetailView(detail)} tz="UTC" />);
    expect(screen.getByText(/cut at the size limit/i)).toBeInTheDocument();
    expect(screen.getByText(/line 3, column 5/)).toBeInTheDocument();
    expect(screen.queryByText(/checked in the browser/i)).toBeNull();
  });
});
