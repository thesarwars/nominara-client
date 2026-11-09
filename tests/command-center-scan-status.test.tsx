import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandCenter } from "@/components/command-center/CommandCenter";
import { ProjectGrid, ProjectTable, sortRows } from "@/components/command-center/ProjectMatrix";
import { SCAN_POLL_MS, scanRefetchInterval } from "@/components/command-center/ScanStatus";
import type { ProjectSummaryRow } from "@/lib/api/contract";
import { summaryOf } from "./helpers/summary";
import { applyEvent } from "@/lib/query/realtime-map";
import { qk } from "@/lib/query/keys";

type LastScan = NonNullable<ProjectSummaryRow["last_scan"]>;

const shell = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const summaryFn = vi.fn();
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: (...a: unknown[]) => summaryFn(...a), getActionItems: async () => ({ ok: true, data: { items: [], next: null }, wallet: null }) }));
const workspaces = vi.fn();
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => workspaces(), useWalletSink: () => vi.fn() }));

function scan(over: Partial<LastScan> = {}): LastScan {
  return {
    run_id: "22222222-2222-4222-8222-222222222222", status: "completed", trigger: "manual", planned_cells: 17, settled_cells: 17, captured_cells: 17,
    started_at: "2026-10-12T13:00:00Z", completed_at: "2026-10-12T13:08:00Z", rolled_up: true, ...over,
  };
}
function project(over: Partial<ProjectSummaryRow> = {}): ProjectSummaryRow {
  return {
    id: "11111111-1111-4111-8111-111111111111", name: "Acme", slug: "acme", root_domain: "acme.com", kind: "brand", status: "active", paused_by_downgrade_at: null, discovery_status: "completed",
    prompts_active: 10, prompts_cap: 50, open_task_count: 0, open_tasks_by_severity: { critical: 0, high: 0, medium: 0, low: 0 }, domain_verified_at: null, created_at: "2026-10-01T00:00:00Z",
    visibility_blended: 40, visibility_delta_30d: 2, rendering_quality: null, rendering_delta_30d: null, source_coverage: null, aux_score_current: null, sentiment_score: null, sentiment_delta_30d: null,
    sentiment_band: null, confidence: "high", engine_scores: null, sparkline_30d: null, demo_seeded: false, ...over,
  };
}
const tile = <div />;
const grid = (r: ProjectSummaryRow, o: { canRun?: boolean; tz?: string } = {}) =>
  render(<ProjectGrid rows={[r]} hrefFor={(x) => `/p/${x.slug}/overview`} tile={tile} engines={[]} tz={o.tz ?? "UTC"} canRun={o.canRun ?? true} />);
const list = (r: ProjectSummaryRow, o: { canRun?: boolean; tz?: string } = {}) =>
  render(<ProjectTable rows={[r]} hrefFor={(x) => `/p/${x.slug}/overview`} engines={[]} tz={o.tz ?? "UTC"} canRun={o.canRun ?? true} />);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("STORY-175 AC4/AC7: one status line per card, same line in the list view", () => {
  const views = { grid, list } as const;
  for (const [name, view] of Object.entries(views)) {
    describe(name, () => {
      it("AC4 #1: last_scan null -> Not scanned yet + Run first scan (links to the project, where the price is shown)", () => {
        view(project({ last_scan: null }));
        expect(screen.getByText("Not scanned yet")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /run first scan/i })).toHaveAttribute("href", "/p/acme/overview");
      });
      it("AC4 #1: last_scan undefined is treated as null", () => {
        view(project());
        expect(screen.getByText("Not scanned yet")).toBeInTheDocument();
      });
      it("AC4 #1: a viewer sees Not scanned yet but no Run first scan", () => {
        view(project({ last_scan: null }), { canRun: false });
        expect(screen.getByText("Not scanned yet")).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: /run first scan/i })).toBeNull();
      });
      it("AC4 #2: running -> Scanning · 11 of 17 answers", () => {
        view(project({ last_scan: scan({ status: "running", captured_cells: 11, settled_cells: 11, completed_at: null, rolled_up: false }) }));
        expect(screen.getByText(/Scanning · 11 of 17 answers/)).toBeInTheDocument();
      });
      it("AC4: queued also reads Scanning", () => {
        view(project({ last_scan: scan({ status: "queued", captured_cells: 0, settled_cells: 0, started_at: null, completed_at: null, rolled_up: false }) }));
        expect(screen.getByText(/Scanning · 0 of 17 answers/)).toBeInTheDocument();
      });
      it("AC4 #3: completed or partial, not rolled up -> Processing results", () => {
        view(project({ last_scan: scan({ rolled_up: false }) }));
        expect(screen.getByText(/Processing results/)).toBeInTheDocument();
        cleanup();
        view(project({ last_scan: scan({ status: "partial", rolled_up: false }) }));
        expect(screen.getByText(/Processing results/)).toBeInTheDocument();
      });
      it("AC4 #4: rolled up -> Last scan {date} in the workspace timezone, UTC in the tooltip", () => {
        view(project({ last_scan: scan() }), { tz: "America/New_York" });
        const el = screen.getByText("Last scan Oct 12, 09:08");
        expect(el).toHaveAttribute("title", expect.stringContaining("2026-10-12 13:08 UTC"));
      });
      it("AC4 #5: failed -> Last scan failed + Retry; rolled_up is ignored", () => {
        view(project({ last_scan: scan({ status: "failed", rolled_up: false, captured_cells: 3 }) }));
        expect(screen.getByText("Last scan failed")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /retry/i })).toHaveAttribute("href", "/p/acme/overview");
        expect(screen.queryByText(/Processing results/)).toBeNull();
      });
      it("AC4 #5: canceled reads as failed; Retry hidden for a viewer", () => {
        view(project({ last_scan: scan({ status: "canceled", rolled_up: false }) }), { canRun: false });
        expect(screen.getByText("Last scan failed")).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: /retry/i })).toBeNull();
      });
      it("AC4: terminal run that captured nothing is rolled_up true and reads as a dated last scan, not Processing", () => {
        view(project({ last_scan: scan({ captured_cells: 0, rolled_up: true }) }));
        expect(screen.queryByText(/Processing results/)).toBeNull();
        expect(screen.getByText(/^Last scan Oct 12/)).toBeInTheDocument();
      });
    });
  }

  it("AC7: the list view has a Last scan column", () => {
    list(project({ last_scan: scan() }));
    expect(screen.getByRole("columnheader", { name: "Last scan" })).toBeInTheDocument();
  });

  it("AC8: the line is text; the pulsing dot is motion-safe and hidden from assistive tech", () => {
    const { container } = grid(project({ last_scan: scan({ status: "running", captured_cells: 1, completed_at: null, rolled_up: false }) }));
    const dot = container.querySelector("[data-scan-dot]")!;
    expect(dot).toHaveAttribute("aria-hidden", "true");
    expect(dot.className).toMatch(/motion-safe:animate-pulse/);
    expect(dot.className).not.toMatch(/(^|\s)animate-pulse/);
    expect(within(container.querySelector("article")!).getByText(/Scanning · 1 of 17 answers/)).toBeInTheDocument();
  });
});

describe("STORY-175 AC6 #9: recency sort", () => {
  it("orders by completed_at, falls back to started_at, never-scanned last", () => {
    const rows = [
      project({ id: "never", name: "Never", last_scan: null }),
      project({ id: "old", name: "Old", last_scan: scan({ completed_at: "2026-10-01T00:00:00Z" }) }),
      project({ id: "running", name: "Running", last_scan: scan({ status: "running", started_at: "2026-10-12T12:00:00Z", completed_at: null, rolled_up: false }) }),
      project({ id: "new", name: "New", last_scan: scan({ completed_at: "2026-10-12T13:08:00Z" }) }),
      project({ id: "undef", name: "Undef" }),
    ];
    const ids = sortRows(rows, "recency").map((r) => r.id);
    expect(ids.slice(0, 3)).toEqual(["new", "running", "old"]);
    expect(new Set(ids.slice(3))).toEqual(new Set(["never", "undef"]));
  });
});

describe("STORY-175 AC5 #8: live updates", () => {
  it("scanRefetchInterval polls only while some card is scanning or processing", () => {
    const s = (...ls: (LastScan | null | undefined)[]) => summaryOf(ls.map((l, i) => project({ id: String(i), last_scan: l })));
    expect(scanRefetchInterval(s(null, scan()))).toBe(false);
    expect(scanRefetchInterval(s(scan({ status: "failed", rolled_up: false })))).toBe(false);
    expect(scanRefetchInterval(s(undefined))).toBe(false);
    expect(scanRefetchInterval(undefined)).toBe(false);
    expect(scanRefetchInterval(s(scan(), scan({ status: "running", rolled_up: false })))).toBe(SCAN_POLL_MS);
    expect(scanRefetchInterval(s(scan({ rolled_up: false })))).toBe(SCAN_POLL_MS);
    expect(SCAN_POLL_MS).toBeGreaterThanOrEqual(10_000);
  });

  it("realtime run.completed / run.failed invalidate the summary key", () => {
    for (const event of ["run.completed", "run.failed"]) {
      const qc = new QueryClient();
      const spy = vi.spyOn(qc, "invalidateQueries");
      applyEvent(qc, "ws-1", { event, data: { run_id: "r1", project_id: "p1" } });
      expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual(qk.summary("ws-1"));
    }
  });

  it("AC5 #8 (decision 79): the first run.progress for an unseen run invalidates the summary, later frames of it do not", () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const frame = (run_id: string) => ({ event: "run.progress", data: { run_id, project_id: "p1", planned: 17, captured: 1, skipped: 0, failed: 0, pct: 6, eta_ms: null } });
    const keys = () => spy.mock.calls.map((c) => c[0]?.queryKey);
    applyEvent(qc, "ws-1", frame("r1"));
    expect(keys()).toEqual([qk.summary("ws-1")]);
    applyEvent(qc, "ws-1", frame("r1"));
    applyEvent(qc, "ws-1", frame("r1"));
    expect(keys()).toHaveLength(1);
    applyEvent(qc, "ws-1", frame("r2"));
    expect(keys()).toEqual([qk.summary("ws-1"), qk.summary("ws-1")]);
  });

  it("AC5 #8: a run id seen in one workspace is still unseen in another, and the invalidation is scoped to the frame's workspace", () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const data = { run_id: "r1", project_id: "p1", planned: 4, captured: 1, skipped: 0, failed: 0, pct: 25, eta_ms: null };
    applyEvent(qc, "ws-1", { event: "run.progress", data });
    applyEvent(qc, "ws-2", { event: "run.progress", data });
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([qk.summary("ws-1"), qk.summary("ws-2")]);
  });

  it("AC5 #8: a run started elsewhere moves a mounted card to Scanning on its first progress frame, without a reload", async () => {
    const idle = summaryOf([project({ last_scan: scan() })]);
    const running = summaryOf([project({ last_scan: scan({ status: "running", captured_cells: 1, completed_at: null, rolled_up: false }) })]);
    summaryFn.mockResolvedValueOnce({ ok: true, data: idle, wallet: null }).mockResolvedValue({ ok: true, data: running, wallet: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}>{<CommandCenter />}</QueryClientProvider>);
    expect(await screen.findByText(/^Last scan Oct 12/)).toBeInTheDocument();
    await act(async () => {
      applyEvent(qc, "ws-1", { event: "run.progress", data: { run_id: "r9", project_id: "p1", planned: 17, captured: 1, skipped: 0, failed: 0, pct: 6, eta_ms: null } });
    });
    expect(await screen.findByText(/Scanning · 1 of 17 answers/)).toBeInTheDocument();
    expect(summaryFn).toHaveBeenCalledTimes(2);
  });

  const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;
  beforeEach(() => {
    shell.mockReturnValue({ me: { data: { persona: null, timezone: "UTC" } }, ws: "ws-1", ents: { data: undefined }, wallet: { data: undefined }, zeroProjectTier: false, projectsMax: 3 });
    workspaces.mockReturnValue({ data: [{ workspace_id: "ws-1", role: "owner" }] });
  });

  it("polls every SCAN_POLL_MS while scanning, moves to the next state, then stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const running = summaryOf([project({ last_scan: scan({ status: "running", captured_cells: 11, completed_at: null, rolled_up: false }) })]);
    const done = summaryOf([project({ last_scan: scan() })]);
    summaryFn.mockResolvedValueOnce({ ok: true, data: running, wallet: null }).mockResolvedValue({ ok: true, data: done, wallet: null });
    render(wrap(<CommandCenter />));
    expect(await screen.findByText(/Scanning · 11 of 17 answers/)).toBeInTheDocument();
    expect(summaryFn).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS + 100);
    });
    expect(await screen.findByText(/^Last scan Oct 12/)).toBeInTheDocument();
    expect(summaryFn).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS * 4);
    });
    expect(summaryFn).toHaveBeenCalledTimes(2);
  });
});

describe("STORY-175 AC4 #4: the date is in the WORKSPACE timezone, wired through the Command Center", () => {
  beforeEach(() => {
    shell.mockReturnValue({ me: { data: { persona: null, timezone: "UTC" } }, ws: "ws-1", ents: { data: undefined }, wallet: { data: undefined }, zeroProjectTier: false, projectsMax: 3 });
    workspaces.mockReturnValue({ data: [{ workspace_id: "ws-1", role: "owner" }] });
  });
  it("formats Last scan in workspace detail's timezone, not the user's /me timezone (which is UTC here)", async () => {
    summaryFn.mockResolvedValue({ ok: true, data: summaryOf([project({ last_scan: scan({ completed_at: "2026-10-12T23:30:00Z" }) })]), wallet: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(qk.me(), { active_workspace_id: "ws-1", timezone: "UTC" });
    qc.setQueryData(qk.workspace("ws-1"), { detail: { timezone: "Asia/Kolkata" }, etag: undefined });
    render(<QueryClientProvider client={qc}>{<CommandCenter />}</QueryClientProvider>);
    // 23:30Z is 05:00 on Oct 13 in Kolkata (UTC+5:30): a UTC rendering would say Oct 12, 23:30.
    expect(await screen.findByText(/^Last scan Oct 13, 05:00/)).toBeInTheDocument();
    expect(screen.getByText(/^Last scan/)).toHaveAttribute("title", expect.stringMatching(/UTC/));
  });
});
