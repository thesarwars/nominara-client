import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompareRuns } from "@/components/tools/CompareRuns";
import { RunResult } from "@/components/tools/RunResult";
import type { ApiToolRunDetail } from "@/lib/api/contract";
import { toolRunDetailView } from "@/lib/api/tool-runs";
import { mount, ok, shell, storedScan } from "./helpers/story-095";

// STORY-084 AC "the comparison itself is stored on the shared timeline and re-openable free": a Compare Runs row in Tools history opens
// to its comparison again, through the same free POST (the server answers reopened: true), and never to an empty result.
const useShell = vi.fn();
const search = vi.fn(() => new URLSearchParams());
const t = { compareRuns: vi.fn(), comparableRuns: vi.fn(), listToolRuns: vi.fn(), getToolRun: vi.fn() };
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({
  compareRuns: (...a: unknown[]) => t.compareRuns(...a),
  comparableRuns: (...a: unknown[]) => t.comparableRuns(...a),
  listToolRuns: (...a: unknown[]) => t.listToolRuns(...a),
  getToolRun: (...a: unknown[]) => t.getToolRun(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => search() }));

const OLD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NEW = "11111111-1111-4111-8111-111111111111"; // storedScan's id, created 2026-10-27T12:00Z
const STATEMENT = "This compares two saved moments, not a trend: two observations of the same input, nothing in between.";
const refs = { base: { id: OLD, created_at: "2026-10-20T12:00:00.000Z", expires_at: "2026-11-19T12:00:00.000Z" }, compare: { id: NEW, created_at: "2026-10-27T12:00:00.000Z", expires_at: "2026-11-26T12:00:00.000Z" } };
const response = (over: Record<string, unknown> = {}) => ({
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", tool_key: "compare_runs", compared_tool: "visibility_scan", ...refs, scan: { engines: [] }, audit: null,
  credits_charged: 0, reopened: true, not_tracked: true, not_tracked_note: "Not tracked — a comparison is not scored into any project.", did_not_check: "Nothing was re-captured.", statement: STATEMENT, ...over,
});
const view = (id: string, at: string) => ({ tool_run_id: id, tool_key: "visibility_scan", title: "Visibility Scan — Acme", status: "completed", credits_charged: 10, created_at: at, pinned: false, brand: "Acme", input_key: "k", expired: null, headline: {} });
const wireRun = (id: string, at: string) => ({ id, tool_key: "visibility_scan", status: "completed", created_at: at, inputs: { brand_name: "Acme", brand_url: null, target_url: null, query_text: "q", prompt_texts: null, engine_keys: [], locale: "en-US" }, headline: {} });

/** A stored Compare Runs row as GET /v1/tools/runs/{id} serves it: the result holds only the pair. */
const compareRow = () =>
  toolRunDetailView({
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    tool_key: "compare_runs",
    status: "completed",
    created_by: null,
    created_at: "2026-10-28T12:00:00.000Z",
    expires_at: "2026-11-27T12:00:00.000Z",
    pinned: false,
    inputs: { brand_name: null, brand_url: null, target_url: null, query_text: null, prompt_texts: null, engine_keys: [], locale: "en-US" },
    headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: null, pages_scanned: null, items_kept: null },
    engines_succeeded: [],
    engines_failed: [],
    credits_charged: 0,
    duration_ms: null,
    cache_layer: null,
    error_code: null,
    diff_base_run_id: OLD,
    diff_compare_run_id: NEW,
    converted_project_id: null,
    converted_at: null,
    presentation: { not_tracked: true, not_tracked_note: "n", did_not_check: "d", estimated_fields: [] },
    expired: null,
    result: { schema_version: 1, compared_tool: "visibility_scan", base_run_id: OLD, compare_run_id: NEW },
    conversion: { state: "unavailable", reason: "tool_not_convertible", credits: 0, prefill: { project_name: null, root_url: null, prompts: [], competitors: [] } },
  } as unknown as ApiToolRunDetail);

beforeEach(() => useShell.mockReturnValue(shell()));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  search.mockImplementation(() => new URLSearchParams());
});

describe("STORY-084 stored comparison", () => {
  it("STORY-084 AC (stored on the timeline, re-openable free): a Compare Runs row reads its stored pair back for free and shows the comparison", async () => {
    t.compareRuns.mockResolvedValue(ok(response()));
    mount(<RunResult run={compareRow()} tz="UTC" />);
    expect(await screen.findByText(STATEMENT)).toBeTruthy();
    expect(t.compareRuns).toHaveBeenCalledWith(OLD, NEW);
    expect(screen.getByText(/Re-opened the stored comparison/)).toBeTruthy();
  });

  it("STORY-084 AC (stored on the timeline): a pair that can no longer be read says why instead of showing an empty result", async () => {
    t.compareRuns.mockResolvedValue({ ok: false, status: 412, error: { code: "precondition_unmet", message: `run_expired: the base run (${OLD}) expired`, request_id: "r" }, wallet: null });
    mount(<RunResult run={compareRow()} tz="UTC" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/expired/);
  });
});

describe("STORY-084 FR-TL-05: the earlier run is the base even when the first run is outside the listed page", () => {
  it("a first run missing from the list is read for its own date, and the pair is sent oldest first", async () => {
    search.mockImplementation(() => new URLSearchParams(`a=${NEW}`));
    t.listToolRuns.mockResolvedValue(ok([view(MID, "2026-10-22T12:00:00.000Z"), view(OLD, "2026-10-20T12:00:00.000Z")]));
    t.getToolRun.mockResolvedValue(ok(storedScan()));
    t.comparableRuns.mockResolvedValue(ok({ run_id: NEW, comparable: [wireRun(OLD, "2026-10-20T12:00:00.000Z")] }));
    t.compareRuns.mockResolvedValue(ok(response()));
    mount(<CompareRuns />);
    await waitFor(() => expect((screen.getByLabelText(/Second run/) as HTMLSelectElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText(/Second run/), { target: { value: OLD } });
    const go = screen.getByRole("button", { name: /Compare — free/ });
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(go);
    await waitFor(() => expect(t.compareRuns).toHaveBeenCalledWith(OLD, NEW));
  });

  it("Compare is not offered while either run's date is unknown, so an unordered pair is never sent", async () => {
    search.mockImplementation(() => new URLSearchParams(`a=${NEW}`));
    t.listToolRuns.mockResolvedValue(ok([view(MID, "2026-10-22T12:00:00.000Z"), view(OLD, "2026-10-20T12:00:00.000Z")]));
    t.getToolRun.mockReturnValue(new Promise(() => undefined));
    t.comparableRuns.mockResolvedValue(ok({ run_id: NEW, comparable: [wireRun(OLD, "2026-10-20T12:00:00.000Z")] }));
    mount(<CompareRuns />);
    await waitFor(() => expect((screen.getByLabelText(/Second run/) as HTMLSelectElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText(/Second run/), { target: { value: OLD } });
    expect((screen.getByRole("button", { name: /Compare — free/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("STORY-085 AC3: a run the tool just stored reaches the command bar's index", () => {
  it("a successful comparison invalidates the tool-run list, which keepEntityIndexFresh turns into an index refresh", async () => {
    const spy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    search.mockImplementation(() => new URLSearchParams());
    t.listToolRuns.mockResolvedValue(ok([view(OLD, "2026-10-20T12:00:00.000Z"), view(NEW, "2026-10-27T12:00:00.000Z")]));
    t.comparableRuns.mockResolvedValue(ok({ run_id: OLD, comparable: [wireRun(NEW, "2026-10-27T12:00:00.000Z")] }));
    t.compareRuns.mockResolvedValue(ok(response({ reopened: false })));
    mount(<CompareRuns />);
    fireEvent.change(await screen.findByLabelText("First run"), { target: { value: OLD } });
    await waitFor(() => expect((screen.getByLabelText(/Second run/) as HTMLSelectElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText(/Second run/), { target: { value: NEW } });
    await waitFor(() => expect((screen.getByRole("button", { name: /Compare — free/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Compare — free/ }));
    await screen.findByText(STATEMENT);
    expect(spy).toHaveBeenCalledWith({ queryKey: ["ws", "ws-1", "tool-runs"] });
    spy.mockRestore();
  });
});
