import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunStatus } from "@/components/overview/RunStatus";
import { SchedulePanel } from "@/components/overview/SchedulePanel";
import { Toaster } from "@/components/feedback/Toaster";
import { useToasts } from "@/components/feedback/toast";
import type { ApiResult, Run, RunEstimate, Scorecards } from "@/lib/api/contract";

/**
 * NEW-A-9 checkpoint-2: the 409 price-changed state, the undo gate, and the keyboard path.
 * (The wire headers are asserted in deep-scan-headers.test.ts against the real tracking module.)
 */
vi.mock("@/lib/api/tracking", () => ({ estimateRun: vi.fn(), triggerDeepScan: vi.fn(), undoRun: vi.fn(), cancelRun: vi.fn(), getRun: vi.fn() }));
import * as tracking from "@/lib/api/tracking";
// Not a permissions test: the viewer is the owner, so the matrix enables every control here.
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
const t = vi.mocked(tracking);

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const est = (over: Partial<RunEstimate> = {}, confirm = false): RunEstimate => ({
  credits: 10, forecast: { planned_cells: 10, live_cells: 8, cached_cells: 2, cached_by_layer: { l1: 2, l2: 0 } }, prompt_count: 5, engine_keys: ["gemini"], capturable: true, credits_charged: 0,
  wallet: { available: 500, after: 490, shortfall: null, cycle_end: "2026-11-01" }, scans_affordable: 50, confirmation: { required: confirm, reasons: confirm ? ["credits_above_threshold"] : [] }, ...over,
});
const run = (over: Partial<Run> = {}): Run => ({
  run_id: "r1", project_id: "p1", trigger: "manual", status: "queued", engine_keys: ["gemini"], planned: 10, captured: 0, skipped: 0, failed: 0, pct: 0, eta_ms: null, started_at: null, finished_at: null, charge: null,
  forecast: { planned_cells: 10, live_cells: 8, cached_cells: 2, cached_by_layer: { l1: 2, l2: 0 } }, ...over,
});
function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}
const panel = () =>
  wrap(
    <>
      <SchedulePanel ws="w1" project={{ id: "p1", name: "Acme", prompts_active: 5 }} sc={{ engines: [] } as unknown as Scorecards} price={10} available={500} prioritySubset={null} timeZone="UTC" />
      <Toaster />
    </>,
  );
const trigger = () => screen.getByRole("button", { name: /run deep scan now/i });

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  useToasts.setState({ toasts: [] });
});

describe("NEW-A-9 AC2: Undo is offered only when no confirmation was required", () => {
  it("NEW-A-9 AC2: a scan confirmed through the modal gets no Undo action, and no Undo button renders", async () => {
    t.estimateRun.mockResolvedValue(ok(est({ credits: 100 }, true)));
    t.triggerDeepScan.mockResolvedValue(ok(run()));
    panel();
    await userEvent.click(trigger());
    await userEvent.click(await screen.findByRole("button", { name: /confirm — 100/i }));
    await waitFor(() => expect(useToasts.getState().toasts).toHaveLength(1));
    expect(t.triggerDeepScan).toHaveBeenCalledWith("p1", 100);
    expect(useToasts.getState().toasts[0]!.action).toBeUndefined();
    expect(screen.queryByRole("button", { name: /undo/i })).toBeNull();
  });
});

describe("NEW-A-9 AC4: 409 price_changed on confirm", () => {
  it("NEW-A-9 AC4: the modal re-opens with the old and new figures, and confirming sends the NEW figure", async () => {
    t.estimateRun.mockResolvedValueOnce(ok(est({ credits: 100 }, true))).mockResolvedValueOnce(ok(est({ credits: 120 }, true)));
    t.triggerDeepScan.mockResolvedValueOnce(fail(409, "price_changed", { recomputed: 120 })).mockResolvedValueOnce(ok(run()));
    panel();
    await userEvent.click(trigger());
    await userEvent.click(await screen.findByRole("button", { name: /confirm — 100/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/price changed/i);
    expect(alert).toHaveTextContent("100");
    expect(alert).toHaveTextContent("120");
    expect(t.triggerDeepScan).toHaveBeenCalledTimes(1);
    await userEvent.click(await screen.findByRole("button", { name: /confirm — 120/i }));
    await waitFor(() => expect(t.triggerDeepScan).toHaveBeenCalledTimes(2));
    expect(t.triggerDeepScan).toHaveBeenLastCalledWith("p1", 120);
  });
});

describe("NEW-A-9 AC4: the whole flow completes from the keyboard", () => {
  it("NEW-A-9 AC4: Enter on the trigger opens the modal, Tab reaches Confirm, Enter starts the scan; focus never leaves the dialog", async () => {
    t.estimateRun.mockResolvedValue(ok(est({ credits: 100 }, true)));
    t.triggerDeepScan.mockResolvedValue(ok(run()));
    const user = userEvent.setup();
    panel();
    trigger().focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    for (let i = 0; i < 4 && document.activeElement !== screen.getByRole("button", { name: /confirm — 100/i }); i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /confirm — 100/i }));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(t.triggerDeepScan).toHaveBeenCalledWith("p1", 100));
  });
  it("NEW-A-9 AC4: below the threshold, Enter starts it and the Undo is reachable and operable by keyboard", async () => {
    t.estimateRun.mockResolvedValue(ok(est()));
    t.triggerDeepScan.mockResolvedValue(ok(run()));
    t.undoRun.mockResolvedValue(ok({ run: run({ status: "canceled" }), credits_refunded: 10, refusal: null }));
    const user = userEvent.setup();
    panel();
    trigger().focus();
    await user.keyboard("{Enter}");
    const undo = await screen.findByRole("button", { name: /^undo/i });
    undo.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(t.undoRun).toHaveBeenCalledWith("r1"));
  });
  it("NEW-A-9 AC4: Cancel scan is operable by keyboard and the run reads cancelled", async () => {
    t.getRun.mockResolvedValue(ok(run({ status: "running", pct: 30 })));
    t.cancelRun.mockResolvedValue(ok(run({ status: "canceled", pct: 30 })));
    const user = userEvent.setup();
    wrap(<RunStatus ws="w1" runId="r1" onClose={() => undefined} />);
    (await screen.findByRole("button", { name: /cancel scan/i })).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(t.cancelRun).toHaveBeenCalledWith("r1"));
    expect(await screen.findByText(/scan cancelled/i)).toBeInTheDocument();
  });
});
