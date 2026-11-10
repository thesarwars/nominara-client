import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/projects", () => ({ getDiscovery: vi.fn(), confirmDiscovery: vi.fn() }));
vi.mock("@/lib/api/tracking", () => ({ retryFirstRun: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn() }));
import * as categories from "@/lib/api/categories";
import * as projects from "@/lib/api/projects";
import * as tracking from "@/lib/api/tracking";
import { setLiveRun } from "@/lib/realtime/live-runs";
import { FirstResults } from "@/components/overview/FirstResults";

const ok = (data: unknown, status = 200) => ({ ok: true, status, data, wallet: null }) as never;
const refused = (reason: string, status = 409) => ({ ok: false, status, error: { code: "conflict", message: "server words", details: { reason }, request_id: "r" }, wallet: null }) as never;
const discovery = { discovery_status: "completed", duration_ms: 7000, competitors_proposed: [], prompts_generated: [], prompts_free_remaining: 10, credits_charged: 0, fields: {}, low_confidence_fields: [] };
const newRun = { run_id: "r2", project_id: "p1", trigger: "scheduled", status: "queued", engine_keys: ["gemini", "openai", "claude"], planned: 30, captured: 0, skipped: 0, failed: 0, pct: 0, eta_ms: 40000, started_at: null, finished_at: null, charge: null, forecast: {} };

let qc: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(categories.listBusinessCategories).mockResolvedValue(ok([]));
  vi.mocked(projects.getDiscovery).mockResolvedValue(ok(discovery));
  vi.mocked(tracking.retryFirstRun).mockResolvedValue(ok(newRun, 202));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
function mount(engines: string[] = ["gemini", "openai", "claude"], engineCount = 3) {
  setLiveRun(qc, "w1", { run_id: "r1", project_id: "p1", planned: 30, captured: 0, pct: 0, eta_seconds: null, state: "failed", failed_engines: engines });
  return render(<QueryClientProvider client={qc}><FirstResults ws="w1" projectId="p1" engineCount={engineCount} onDone={vi.fn()} /></QueryClientProvider>);
}
const button = () => screen.queryByRole("button", { name: /try again — free/i });

describe("STORY-195 AC4 / STORY-088: the free retry of a first run that failed completely", () => {
  it("STORY-088 scenario 16: when every engine failed, 'Try again — free' is offered, says no charge, and asks the API once", async () => {
    const u = userEvent.setup();
    mount();
    expect(await screen.findByRole("heading", { name: /every engine is unavailable/i })).toBeInTheDocument();
    expect(screen.getByText(/free, once, and nothing is charged/i)).toBeInTheDocument();
    await u.click(button()!);
    expect(tracking.retryFirstRun).toHaveBeenCalledTimes(1);
    expect(tracking.retryFirstRun).toHaveBeenCalledWith("p1");
  });

  it("STORY-088 scenario 16: an accepted retry replaces the failure with the new run's progress, never an empty dashboard", async () => {
    const u = userEvent.setup();
    mount();
    await u.click(await screen.findByRole("button", { name: /try again — free/i }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: /every engine is unavailable/i })).toBeNull());
    expect(screen.getByRole("progressbar", { name: /first scan progress/i })).toBeInTheDocument();
  });

  it("STORY-088 scenario 16: one engine down of three is not a complete failure, so there is no retry to offer", async () => {
    mount(["gemini"]);
    await screen.findByText(/getting your first answers/i);
    expect(button()).toBeNull();
  });

  it.each([
    ["no_first_run", /no first scan/i],
    ["run_since_first_run", /scanned again since its first scan/i],
    ["not_all_degraded", /did not fail for every engine/i],
    ["failure_not_degradation", /other than every engine being unavailable/i],
    ["retry_already_used", /already been used/i],
  ])("STORY-195 AC4: 409 %s hides the retry and says why in plain words", async (reason, words) => {
    const u = userEvent.setup();
    vi.mocked(tracking.retryFirstRun).mockResolvedValue(refused(reason));
    mount();
    await u.click(await screen.findByRole("button", { name: /try again — free/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect(screen.getByRole("alert")).not.toHaveTextContent("server words");
    expect(button()).toBeNull();
    expect(screen.getByRole("heading", { name: /every engine is unavailable/i })).toBeInTheDocument(); // the outage is still stated
  });

  it("STORY-195 AC4: 409 run_in_progress means wait: the control is disabled with the reason, then comes back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.mocked(tracking.retryFirstRun).mockResolvedValue(refused("run_in_progress"));
    mount();
    await u.click(await screen.findByRole("button", { name: /try again — free/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/hasn.t finished yet/i);
    expect(button()).toBeDisabled();
    await act(async () => void (await vi.advanceTimersByTimeAsync(6000)));
    expect(button()).toBeEnabled();
  });

  it("STORY-195 AC4: any other refusal shows the server's reason and leaves the retry available", async () => {
    const u = userEvent.setup();
    vi.mocked(tracking.retryFirstRun).mockResolvedValue({ ok: false, status: 429, error: { code: "quota_exceeded", message: "Capture capacity is used up for now.", request_id: "r" }, wallet: null } as never);
    mount();
    await u.click(await screen.findByRole("button", { name: /try again — free/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Capture capacity is used up for now.");
    expect(button()).toBeEnabled();
  });
});
