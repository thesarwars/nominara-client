import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompareRuns } from "@/components/tools/CompareRuns";
import { mount, ok, shell } from "./helpers/story-095";

// STORY-084 Compare Runs on the served routes: POST /v1/tools/compare-runs and GET /v1/tools/runs/{id}/comparable
// (shapes read from nominara-api contracts/tools/compare-runs.schema.ts and the generated client's types).
const useShell = vi.fn();
const search = vi.fn(() => new URLSearchParams());
const t = { compareRuns: vi.fn(), comparableRuns: vi.fn(), listToolRuns: vi.fn() };
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({
  compareRuns: (...a: unknown[]) => t.compareRuns(...a),
  comparableRuns: (...a: unknown[]) => t.comparableRuns(...a),
  listToolRuns: (...a: unknown[]) => t.listToolRuns(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => search() }));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STATEMENT = "This compares two saved moments, not a trend: two observations of the same input, nothing in between.";

const view = (id: string, at: string) => ({ tool_run_id: id, tool_key: "visibility_scan", title: "Visibility Scan — Acme · “best crm”", status: "completed", credits_charged: 10, created_at: at, pinned: false, brand: "Acme", input_key: "k", expired: null, headline: {} });
const wireRun = (id: string, at: string) => ({ id, tool_key: "visibility_scan", status: "completed", created_at: at, inputs: { brand_name: "Acme", brand_url: "https://acme.test", target_url: null, query_text: "best crm", prompt_texts: null, engine_keys: [], locale: "en-US" }, headline: {} });
const snap = (over: Record<string, unknown> = {}) => ({ brand_present: true, rank_position: 2, sov: 0.31, sentiment_label: "positive", sentiment_score: 0.6, citation_count: 2, ...over });
const refs = { base: { id: A, created_at: "2026-10-20T12:00:00.000Z", expires_at: "2026-11-19T12:00:00.000Z" }, compare: { id: B, created_at: "2026-10-27T12:00:00.000Z", expires_at: "2026-11-26T12:00:00.000Z" } };
const response = (over: Record<string, unknown> = {}) => ({
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", tool_key: "compare_runs", compared_tool: "visibility_scan", ...refs, scan: { engines: [] }, audit: null,
  credits_charged: 0, reopened: false, not_tracked: true, not_tracked_note: "Not tracked — a comparison is not scored into any project.", did_not_check: "Nothing was re-captured.", statement: STATEMENT, ...over,
});
const engineBoth = (over: Record<string, unknown> = {}) => ({
  engine: "gemini", presence: "both", base: snap(), compare: snap({ rank_position: 3, sov: 0.25, sentiment_label: "neutral", citation_count: 4 }),
  delta: { brand_presence_changed: false, rank_position: 1, sov: -0.06, sentiment_changed: true, sentiment_score: -0.4, citation_count: 2 },
  excerpt_diff: [{ op: "equal", text: "Acme" }, { op: "delete", text: "leads" }, { op: "insert", text: "trails" }], excerpt_diff_truncated: false, ...over,
});

async function openPair() {
  t.listToolRuns.mockResolvedValue(ok([view(A, "2026-10-20T12:00:00.000Z"), view(B, "2026-10-27T12:00:00.000Z")]));
  t.comparableRuns.mockResolvedValue(ok({ run_id: A, comparable: [wireRun(B, "2026-10-27T12:00:00.000Z")] }));
  mount(<CompareRuns />);
  fireEvent.change(await screen.findByLabelText("First run"), { target: { value: A } });
  await waitFor(() => expect((screen.getByLabelText(/Second run/) as HTMLSelectElement).disabled).toBe(false));
  fireEvent.change(screen.getByLabelText(/Second run/), { target: { value: B } });
  await waitFor(() => expect((screen.getByRole("button", { name: /Compare — free/ }) as HTMLButtonElement).disabled).toBe(false));
}
const compareNow = async () => {
  fireEvent.click(screen.getByRole("button", { name: /Compare — free/ }));
  await screen.findByText(STATEMENT);
};

beforeEach(() => useShell.mockReturnValue(shell()));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  search.mockImplementation(() => new URLSearchParams());
});

describe("STORY-084 Compare Runs client", () => {
  it("STORY-084 scenario 2 (AC2): the second run is chosen only from the served comparable list for the first run, never grouped on the client", async () => {
    await openPair();
    expect(t.comparableRuns).toHaveBeenCalledWith(A);
    const second = screen.getByLabelText(/Second run/) as HTMLSelectElement;
    expect([...second.options].map((o) => o.value)).toEqual(["", B]);
  });

  it("STORY-084 scenario 2 (FR-TL-05b): an empty comparable list offers to run again at the stated price and withholds Compare", async () => {
    t.listToolRuns.mockResolvedValue(ok([view(A, "2026-10-20T12:00:00.000Z"), view(B, "2026-10-27T12:00:00.000Z")]));
    t.comparableRuns.mockResolvedValue(ok({ run_id: A, comparable: [] }));
    mount(<CompareRuns />);
    fireEvent.change(await screen.findByLabelText("First run"), { target: { value: A } });
    const offer = await screen.findByRole("link", { name: /Run it again — 10 credits/ });
    expect(offer.getAttribute("href")).toBe("/tools/visibility-scan");
    expect(screen.queryByRole("button", { name: /Compare — free/ })).toBeNull();
  });

  it("STORY-084 scenario 1 (AC1): the earlier run is sent as the base whichever was chosen first; the call is free and shows the stored timestamps", async () => {
    t.listToolRuns.mockResolvedValue(ok([view(A, "2026-10-20T12:00:00.000Z"), view(B, "2026-10-27T12:00:00.000Z")]));
    t.comparableRuns.mockResolvedValue(ok({ run_id: B, comparable: [wireRun(A, "2026-10-20T12:00:00.000Z")] }));
    t.compareRuns.mockResolvedValue(ok(response()));
    mount(<CompareRuns />);
    fireEvent.change(await screen.findByLabelText("First run"), { target: { value: B } });
    await waitFor(() => expect((screen.getByLabelText(/Second run/) as HTMLSelectElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText(/Second run/), { target: { value: A } });
    await waitFor(() => expect((screen.getByRole("button", { name: /Compare — free/ }) as HTMLButtonElement).disabled).toBe(false));
    await compareNow();
    expect(t.compareRuns).toHaveBeenCalledWith(A, B);
    const header = screen.getByText(/The older run is kept until/);
    expect(header.textContent).toMatch(/Oct 20, 12:00.*→.*Oct 27, 12:00/);
    expect(header.textContent).toMatch(/kept until Nov 19/);
  });

  it("STORY-084 scenario 12 (AC10): the result carries the not-tracked marker and states two moments, not a trend", async () => {
    await openPair();
    t.compareRuns.mockResolvedValue(ok(response()));
    await compareNow();
    expect(screen.getByText(STATEMENT)).toBeTruthy();
    expect(screen.getByText("not tracked")).toBeTruthy();
    expect(screen.getByText(/Not tracked — a comparison is not scored/)).toBeTruthy();
  });

  it("STORY-084 scenario 13 (AC11): a re-opened stored comparison says so, and is free", async () => {
    await openPair();
    t.compareRuns.mockResolvedValue(ok(response({ reopened: true })));
    await compareNow();
    expect(screen.getByText(/Re-opened the stored comparison/)).toBeTruthy();
  });

  it("STORY-084 scenario 5 (AC4): a scan shows per-engine presence, rank, share, sentiment and citation deltas and a word-level excerpt diff", async () => {
    await openPair();
    t.compareRuns.mockResolvedValue(ok(response({ scan: { engines: [engineBoth()] } })));
    await compareNow();
    const card = screen.getByText("Gemini").closest("div")!.parentElement!;
    const q = within(card);
    expect(q.getByText(/Rank/).textContent).toMatch(/#2.*→.*#3/);
    expect(q.getByText(/SoV/).textContent).toMatch(/31%.*→.*25%/);
    expect(q.getByText(/Sentiment/).textContent).toMatch(/positive.*→.*neutral/);
    expect(q.getByText(/Citations/).textContent).toMatch(/2.*→.*4/);
    expect(q.getByText(/Present/).textContent).toMatch(/yes.*→.*yes/);
    expect(q.getByText("leads").className).toMatch(/line-through/);
    expect(q.getByText("trails").className).toMatch(/bg-ok-bg/);
    expect(q.getByText("Acme").className).not.toMatch(/line-through|bg-ok-bg/);
  });

  it("STORY-084 scenario 7 (AC6): an engine in one run only is Added or Removed with its one side, never a delta from zero; a null rank is a dash", async () => {
    await openPair();
    const added = { engine: "chatgpt", presence: "added", base: null, compare: snap({ rank_position: null }), delta: null, excerpt_diff: null, excerpt_diff_truncated: false };
    const removed = { engine: "perplexity", presence: "removed", base: snap(), compare: null, delta: null, excerpt_diff: null, excerpt_diff_truncated: false };
    t.compareRuns.mockResolvedValue(ok(response({ scan: { engines: [added, removed] } })));
    await compareNow();
    const a = screen.getByText("ChatGPT").closest("div")!.parentElement!;
    expect(within(a).getByText("Added in the later run")).toBeTruthy();
    expect(within(a).getByText(/Rank/).textContent).toBe("Rank —");
    expect(a.textContent).not.toMatch(/→/);
    const r = screen.getByText("Perplexity").closest("div")!.parentElement!;
    expect(within(r).getByText("Removed in the later run")).toBeTruthy();
    expect(r.textContent).not.toMatch(/→/);
    expect(r.textContent).toMatch(/#2/);
  });

  it("STORY-084 scenario 6 (AC5): an audit shows the score delta and the resolved, regressed and new findings, and keeps undetermined ones apart", async () => {
    await openPair();
    const f = (rule: string, severity = "high") => ({ rule_code: rule, title: `Title ${rule}`, severity, url: null });
    const audit = {
      score: { base: 62, compare: 70, delta: 8 },
      resolved: [f("AUX-R-001")], regressed: [{ ...f("AUX-R-002", "critical"), base_severity: "medium" }], new: [f("AUX-R-003")],
      undetermined: { possibly_resolved: [f("AUX-R-004")], possibly_new: [] }, findings_omitted: { base: 0, compare: 3 },
    };
    t.compareRuns.mockResolvedValue(ok(response({ compared_tool: "aux_audit", scan: null, audit })));
    await compareNow();
    expect(screen.getByText(/^AUX/, { selector: "p" }).textContent).toMatch(/62.*→.*70/);
    expect(screen.getByText(/\+8/)).toBeTruthy();
    expect(screen.getByText(/Resolved:/).textContent).toMatch(/Title AUX-R-001/);
    expect(screen.getByText(/Regressed:/).textContent).toMatch(/Title AUX-R-002.*medium.*critical/);
    expect(screen.getByText(/New:/).textContent).toMatch(/Title AUX-R-003/);
    expect(screen.getByText(/Possibly resolved/).textContent).toMatch(/Title AUX-R-004/);
    expect(screen.getByText(/Resolved:/).textContent).not.toMatch(/AUX-R-004/);
    expect(screen.getByText(/findings were omitted/i)).toBeTruthy();
  });

  it("STORY-084 scenarios 3, 4, 8 (AC3, AC7): a refusal is shown with the API's named reason, not a generic error", async () => {
    await openPair();
    const message = `run_expired: the base run (${A}) expired at 2026-11-19T12:00:00.000Z; its stored result was removed by retention and an expired run cannot be compared`;
    t.compareRuns.mockResolvedValue({ ok: false, status: 412, error: { code: "precondition_unmet", message, request_id: "r" }, wallet: null });
    fireEvent.click(screen.getByRole("button", { name: /Compare — free/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/the base run .* expired at 2026-11-19/);
    expect(screen.queryByText(STATEMENT)).toBeNull();
  });

  it("STORY-084 AC9: the screen has no path to a capture - it imports no scan, estimate or run-starting wrapper", () => {
    const src = readFileSync(join(process.cwd(), "components/tools/CompareRuns.tsx"), "utf8");
    const imported = /import \{([^}]*)\} from "@\/lib\/api\/tools"/.exec(src)![1]!.split(",").map((s) => s.trim()).sort();
    expect(imported).toEqual(["compareRuns", "comparableRuns", "listToolRuns"].sort());
    expect(src).not.toMatch(/\/api\/stream|streamTool|\bfetch\(/);
  });

  it("STORY-084: the demo logic is gone - no demo route, no unserved flag, no pending call for Compare Runs", () => {
    const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    expect(read("lib/api/demo-served.ts")).not.toMatch(/compare-runs/);
    expect(read("lib/demo/routes/tools.ts")).not.toMatch(/compare-runs|compare\(/);
    expect(read("lib/api/tools.ts")).not.toMatch(/pending<CompareResult>/);
    expect(read("lib/api/pending.ts")).not.toMatch(/CompareResult/);
  });
});
