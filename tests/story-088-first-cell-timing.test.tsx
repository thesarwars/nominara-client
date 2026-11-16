import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-088 AC (live progress): "the first parsed cell rendering inside the documented objective" (FR-ONB-05: within 90 s p50).
 * The product marks two instants on the User Timing timeline so the time is MEASURABLE, in the e2e run and in a browser's own
 * telemetry later: FIRST_RESULTS_MARK when the progress panel appears, FIRST_CELL_MARK the first time that panel shows at least
 * one captured (parsed) answer. A cell is "parsed" when run.progress counts it as captured. This asserts the marks are placed on
 * the right events: not at zero captured, not for a failed run, once per panel, restarted for a new panel.
 */
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/projects", () => ({ getDiscovery: vi.fn(async () => ({ ok: true, status: 200, data: { discovery_status: "completed", duration_ms: 1, competitors_proposed: [], prompts_generated: [], prompts_free_remaining: 0, credits_charged: 0, fields: {}, low_confidence_fields: [] }, wallet: null })), confirmDiscovery: vi.fn() }));
vi.mock("@/lib/api/tracking", () => ({ retryFirstRun: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn(async () => ({ ok: true, status: 200, data: [], wallet: null })) }));
let run: unknown;
vi.mock("@/lib/realtime/live-runs", () => ({ useLiveRunForProject: () => run }));
import { FirstResults } from "@/components/overview/FirstResults";
import { FIRST_CELL_MARK, FIRST_CELL_OBJECTIVE_MS, FIRST_RESULTS_MARK } from "@/lib/onboarding/first-cell";

const ui = () => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <FirstResults ws="w1" projectId="p1" engineCount={3} onDone={vi.fn()} />
  </QueryClientProvider>
);
const marks = (n: string) => performance.getEntriesByName(n);
const progress = (captured: number, over: object = {}) => ({ run_id: "r1", project_id: "p1", planned: 30, captured, pct: Math.round((captured / 30) * 100), eta_seconds: 20, state: "running", ...over });

beforeEach(() => {
  performance.clearMarks();
  run = undefined;
});
afterEach(cleanup);

describe("STORY-088: time to the first parsed cell is measurable", () => {
  it("STORY-088 first-cell: the objective is the documented 90 s", () => {
    expect(FIRST_CELL_OBJECTIVE_MS).toBe(90_000);
  });

  it("STORY-088 first-cell: the panel marks its own appearance, and no first cell exists while nothing is captured", () => {
    run = progress(0);
    render(ui());
    expect(marks(FIRST_RESULTS_MARK)).toHaveLength(1);
    expect(marks(FIRST_CELL_MARK)).toHaveLength(0);
  });

  it("STORY-088 first-cell: the first cell is marked when run.progress counts one captured, after the panel mark, and only once", () => {
    run = progress(0);
    const { rerender } = render(ui());
    run = progress(1);
    rerender(ui());
    expect(marks(FIRST_CELL_MARK)).toHaveLength(1);
    expect(marks(FIRST_CELL_MARK)[0]!.startTime).toBeGreaterThanOrEqual(marks(FIRST_RESULTS_MARK)[0]!.startTime);
    run = progress(7);
    rerender(ui());
    act(() => undefined);
    expect(marks(FIRST_CELL_MARK)).toHaveLength(1);
  });

  it("STORY-088 first-cell: a run that failed with nothing captured never marks a first cell", () => {
    run = progress(0, { state: "failed", failed_engines: ["a", "b", "c"] });
    render(ui());
    expect(marks(FIRST_CELL_MARK)).toHaveLength(0);
  });

  it("STORY-088 first-cell: a panel that mounts with answers already captured marks the first cell at once (the page was reopened mid-run)", () => {
    run = progress(5);
    render(ui());
    expect(marks(FIRST_CELL_MARK)).toHaveLength(1);
  });

  it("STORY-088 first-cell: a new panel restarts the clock instead of reusing the last one's marks", () => {
    run = progress(2);
    const first = render(ui());
    first.unmount();
    const before = marks(FIRST_RESULTS_MARK)[0]!.startTime;
    run = progress(0);
    render(ui());
    expect(marks(FIRST_RESULTS_MARK)).toHaveLength(1);
    expect(marks(FIRST_RESULTS_MARK)[0]!.startTime).toBeGreaterThanOrEqual(before);
    expect(marks(FIRST_CELL_MARK)).toHaveLength(0);
  });
});
