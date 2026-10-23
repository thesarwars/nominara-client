import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunStatus } from "@/components/overview/RunStatus";
import type { ApiResult, Run, Scorecards } from "@/lib/api/contract";
import { setLiveRun } from "@/lib/realtime/live-runs";

vi.mock("@/lib/api/tracking", () => ({ getRun: vi.fn(), cancelRun: vi.fn() }));
vi.mock("@/lib/api/analytics", () => ({ getScorecards: vi.fn() }));
vi.mock("@/lib/api/settings", () => ({ getLedger: vi.fn() }));
vi.mock("@/lib/run-rollup", () => ({ ROLLUP_POLL_MS: 150, ROLLUP_MAX_POLLS: 3 }));
import * as analytics from "@/lib/api/analytics";
import * as settings from "@/lib/api/settings";
import * as tracking from "@/lib/api/tracking";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const run = (over: Partial<Run> = {}): Run => ({
  run_id: "r1", project_id: "p1", trigger: "manual", status: "completed", engine_keys: ["gemini"], planned: 2, captured: 2, skipped: 0, failed: 0, pct: 100, eta_ms: null, started_at: null, finished_at: null, charge: null,
  forecast: { planned_cells: 2, live_cells: 2, cached_cells: 0, cached_by_layer: { l1: 0, l2: 0 } }, ...over,
});
const sc = (measured: number) => ok({ engines: [{ engine_key: "gemini", measured_cells: measured }] } as unknown as Scorecards);
const mount = (qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
  render(
    <QueryClientProvider client={qc}>
      <RunStatus ws="w1" runId="r1" onClose={() => undefined} />
    </QueryClientProvider>,
  );
  return qc;
};
const t = vi.mocked(tracking);
const a = vi.mocked(analytics);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(settings.getLedger).mockResolvedValue(ok([]) as never);
});
afterEach(cleanup);

describe("E2E-B5: complete is claimed only once results are rolled up", () => {
  it("E2E-B5: a finished run whose scorecards have no measured cells yet reads 'Captured — processing results', then 'complete' when they land", async () => {
    t.getRun.mockResolvedValue(ok(run()));
    a.getScorecards.mockResolvedValueOnce(sc(0)).mockResolvedValue(sc(2));
    mount();
    expect(await screen.findByText(/captured — processing results/i)).toBeInTheDocument();
    expect(screen.queryByText(/deep scan complete/i)).toBeNull();
    expect(await screen.findByText(/deep scan complete/i)).toBeInTheDocument();
    expect(screen.queryByText(/processing results/i)).toBeNull();
  });
  it("E2E-B5: the wait is bounded; if nothing is measured after the last poll it says complete and that results may lag", async () => {
    t.getRun.mockResolvedValue(ok(run()));
    a.getScorecards.mockResolvedValue(sc(0));
    mount();
    expect(await screen.findByText(/captured — processing results/i)).toBeInTheDocument();
    expect(await screen.findByText(/deep scan complete/i)).toBeInTheDocument();
    expect(a.getScorecards.mock.calls.length).toBeLessThanOrEqual(3);
  });
  it("E2E-B5: when results land, the Overview's scorecards cache is invalidated so it refetches", async () => {
    t.getRun.mockResolvedValue(ok(run()));
    a.getScorecards.mockResolvedValue(sc(2));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    mount(qc);
    await screen.findByText(/deep scan complete/i);
    await waitFor(() => expect(spy.mock.calls.some(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(["ws", "w1", "project", "p1", "scorecards"]))).toBe(true));
  });
  it("E2E-B5: a run that captured nothing live does not wait on scorecards", async () => {
    t.getRun.mockResolvedValue(ok(run({ captured: 0, forecast: { planned_cells: 2, live_cells: 0, cached_cells: 2, cached_by_layer: { l1: 2, l2: 0 } } })));
    mount();
    expect(await screen.findByText(/deep scan complete/i)).toBeInTheDocument();
    expect(a.getScorecards).not.toHaveBeenCalled();
  });
  it("E2E-B5: the realtime run.completed event also waits for the rollup", async () => {
    t.getRun.mockResolvedValue(ok(run({ status: "running", pct: 50, captured: 1 })));
    a.getScorecards.mockResolvedValueOnce(sc(0)).mockResolvedValue(sc(2));
    const qc = mount();
    await screen.findByText(/running/i);
    act(() => setLiveRun(qc, "w1", { run_id: "r1", project_id: "p1", planned: 2, captured: 2, pct: 100, eta_seconds: 0, state: "completed" }));
    expect(await screen.findByText(/captured — processing results/i)).toBeInTheDocument();
  });
});

describe("E2E-B6: the banner shows the credits actually committed", () => {
  it("E2E-B6: a charged run states the committed credits", async () => {
    t.getRun.mockResolvedValue(ok(run({ charge: { credits: 500, charged: true, reason: "flat" } })));
    a.getScorecards.mockResolvedValue(sc(2));
    mount();
    expect(await screen.findByText(/charged 500 credits/i)).toBeInTheDocument();
    expect(screen.queryByText(/included, 0 credits/i)).toBeNull();
  });
  it("E2E-B6: when the run carries no charge, the ledger's commit row for this run supplies it", async () => {
    t.getRun.mockResolvedValue(ok(run({ charge: null })));
    a.getScorecards.mockResolvedValue(sc(2));
    vi.mocked(settings.getLedger).mockResolvedValue(ok([{ id: "l1", entry_type: "commit", credits: -500, reference_id: "r1" }, { id: "l0", entry_type: "commit", credits: -200, reference_id: "other" }]) as never);
    mount();
    expect(await screen.findByText(/charged 500 credits/i)).toBeInTheDocument();
    expect(screen.queryByText(/included, 0 credits/i)).toBeNull();
  });
  it("E2E-B6: with no charge and no ledger row the banner states no credit figure rather than a false 0", async () => {
    t.getRun.mockResolvedValue(ok(run({ charge: null })));
    a.getScorecards.mockResolvedValue(sc(2));
    mount();
    await screen.findByText(/deep scan complete/i);
    expect(document.body.textContent).not.toMatch(/included, 0 credits/i);
  });
  it("E2E-B6: a run the API says was not charged still reads 'Included, 0 credits'", async () => {
    t.getRun.mockResolvedValue(ok(run({ trigger: "scheduled", charge: { credits: 0, charged: false, reason: "included" } })));
    a.getScorecards.mockResolvedValue(sc(2));
    mount();
    expect(await screen.findByText(/included, 0 credits/i)).toBeInTheDocument();
  });
});

describe("STORY-089 scenario 23 · Modal AC6 (FR-CST-05): after completion, the flat charge AND the live-versus-cached split, as work done", () => {
  it("states the flat amount charged and how many cells were captured live and how many were already fresh", async () => {
    t.getRun.mockResolvedValue(ok(run({ planned: 120, captured: 90, charge: { credits: 500, charged: true, reason: "flat" }, forecast: { planned_cells: 120, live_cells: 90, cached_cells: 30, cached_by_layer: { l1: 30, l2: 0 } } })));
    a.getScorecards.mockResolvedValue(sc(2));
    mount();
    const line = await screen.findByText(/deep scan complete/i);
    expect(line.textContent).toContain("120 cells — 90 captured live, 30 already fresh.");
    expect(line.textContent).toContain("Charged 500 credits.");
  });

  it("the split is never billing arithmetic: no per-cell price, no multiplication, no subtraction from the flat charge", async () => {
    t.getRun.mockResolvedValue(ok(run({ planned: 120, captured: 90, charge: { credits: 500, charged: true, reason: "flat" }, forecast: { planned_cells: 120, live_cells: 90, cached_cells: 30, cached_by_layer: { l1: 30, l2: 0 } } })));
    a.getScorecards.mockResolvedValue(sc(2));
    mount();
    const line = await screen.findByText(/deep scan complete/i);
    expect(line.textContent).not.toMatch(/×|\bper (cell|answer|prompt)\b|saved|discount|credits? (for|each)/i);
  });
});
