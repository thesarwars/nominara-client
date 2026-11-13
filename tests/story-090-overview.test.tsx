import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-090 (Project Overview) — the scenarios that had a build but no test. Scenario numbers are the story's table.
 * Scenarios 5 and 8 live in shell-chrome / shell-filters (STORY-086), 13 in growth-map-066, 12 in e2e/growth-map-visual.
 * Scenario 18 (identical rollups for a manual and a scheduled scan) and the custom range (7) are NOT here: see the evidence file.
 */
let path = "/p/alpha/overview";
vi.mock("next/navigation", () => ({
  usePathname: () => path,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: path.split("/")[2] ?? "" }),
}));
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
let projectRow: Record<string, unknown> = {};
let summaryEngines: { engine_key: string }[] = [];
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ok({ active_workspace_id: "w1", timezone: "UTC", persona: null, user: { name: "Ada", email: "a@x.test" } })),
  getEntitlements: vi.fn(async () => ok({ entitlements: {} })),
  getWallet: vi.fn(async () => ok({ available: 100, reserved: 0, expiring_soon: null })),
  getAccessGrants: vi.fn(async () => ok([])),
  listWorkspaces: vi.fn(async () => ok([{ workspace_id: "w1", name: "Acme", plan_key: "growth", relationship: "owner", role: "owner" }])),
}));
vi.mock("@/lib/api/projects", () => ({ listProjects: vi.fn(async () => ok([projectRow])) }));
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: vi.fn(async () => ok({ engines: summaryEngines })), getActionItems: vi.fn(async () => ok({ items: [], next: null })) }));
let projectHealth: { engine_key: string; state: string; since: string | null }[] | null = null;
vi.mock("@/lib/api/engines", () => ({
  getEngineStatus: vi.fn(async () => ok({ generated_at: "2026-10-01T00:00:00Z", engines: [] })),
  getProjectEngineHealth: vi.fn(async () => (projectHealth ? ok(projectHealth) : { ok: false as const, status: 503, error: { code: "degraded", message: "down", request_id: "" }, wallet: null })),
}));
vi.mock("@/lib/api/tracking", () => ({ estimateRun: vi.fn(), triggerDeepScan: vi.fn(), undoRun: vi.fn(), cancelRun: vi.fn(), getRun: vi.fn() }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));

import { MetricCards } from "@/components/overview/MetricCards";
import { SchedulePanel } from "@/components/overview/SchedulePanel";
import { TopLevers } from "@/components/overview/TopLevers";
import { VisibilityPanel } from "@/components/overview/VisibilityPanel";
import { ProjectChrome } from "@/components/project/ProjectChrome";
import { MetricLabel } from "@/components/metrics";
import type { GeoDigest, Scorecards } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { useLiveStore } from "@/lib/stores/useLiveStore";

afterEach(cleanup);
const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

type Entry = Scorecards["engines"][number];
const entry = (engine_key: string, over: Partial<Entry> = {}): Entry => ({
  engine_key, display_name: null, cadence_runs_per_cycle: 30, visibility_score: 60, visibility_delta: 4, confidence: "high", confidence_half_width: 2, measured_cells: 120,
  metrics: { presence_rate: 0.5, share_of_voice: 0.2, sentiment_score: 60, citation_share: 0.1, rendering_quality: 0.9, cells_total: 120, cells_present: 60, mentions_total: 80, citations_total: 10, citations_owned: 2 },
  metrics_delta: { presence_rate: 0.05, share_of_voice: 0.02, sentiment_score: 3, citation_share: 0.01, rendering_quality: 0.02 },
  last_captured_at: "2026-10-01T10:00:00Z", next_run_at: "2026-10-02T10:00:00Z", data_source: "live", ...over,
});
const cards = (blended: Partial<Entry>, engines: Entry[] = [entry("gemini")]): Scorecards => ({
  project_id: "p1", timeframe: "30d", window: { from: "2026-09-01", to: "2026-10-01", timezone: "UTC" }, engines, blended: entry("all", blended),
  blend: { policy: "all_measured_engines", live_engines: engines.length, demo_engines: 0, mixed_engines: 0 },
});

describe("STORY-090 scenario 1 · per-engine primary, the blend beside it, with delta, confidence and cell count", () => {
  it("renders every engine row and the blended panel in the same region; the blend lists the per-engine set it blends", () => {
    render(<VisibilityPanel sc={cards({ visibility_score: 61, visibility_delta: 2.5, measured_cells: 240 }, [entry("gemini", { visibility_score: 70 }), entry("chatgpt", { visibility_score: 52 })])} timeZone="UTC" promptsHref="/p/x/prompts" />);
    const region = document.getElementById("visibility")!;
    const blended = within(region).getByTestId("blended-score");
    expect(within(region).getByRole("table", { name: "Per engine Visibility Score" })).toBeInTheDocument();
    expect(within(blended).getByRole("list", { name: "Per engine scores behind the blend" })).toBeInTheDocument();
    expect(blended).toHaveTextContent("n = 240 cells");
    expect(blended).toHaveTextContent(/confidence: high/i);
    expect(blended).toHaveTextContent("2.5");
  });
  it("with no measured engine there is no blended panel at all, only a sentence saying so", () => {
    render(<VisibilityPanel sc={cards({}, [])} timeZone="UTC" promptsHref="/p/x/prompts" />);
    expect(screen.queryByTestId("blended-score")).toBeNull();
    expect(screen.getByText(/No engine has been measured yet/)).toBeInTheDocument();
  });
});

describe("STORY-090 scenario 2 · the displayed cadence follows the configured cadence", () => {
  const cadenceOf = (runs: number | null) => {
    const { unmount } = render(<VisibilityPanel sc={cards({}, [entry("gemini", { cadence_runs_per_cycle: runs })])} timeZone="UTC" promptsHref="/p" />);
    const row = within(screen.getByRole("table", { name: "Per engine Visibility Score" })).getByText("Gemini").closest("tr")!;
    const cell = within(row).getAllByRole("cell")[5]!.textContent;
    unmount();
    return cell;
  };
  it("a different cadence_runs_per_cycle renders a different label, and an unscheduled engine says so", () => {
    expect(cadenceOf(30)).toBe("daily");
    expect(cadenceOf(8)).toBe("twice weekly");
    expect(cadenceOf(4)).toBe("weekly");
    expect(cadenceOf(null)).toBe("not scheduled");
    expect(cadenceOf(2)).toBe("2× per cycle");
  });
});

describe("STORY-090 scenarios 3 and 4 · low confidence suppresses the delta; null is a dash, never 0", () => {
  it("scenario 3: a low-confidence blend shows no period delta on the five cards, even when the payload carries one", () => {
    const { container } = render(<MetricCards sc={cards({ confidence: "low" })} trackedEntities={3} rendering={undefined} base="/p/alpha" />);
    expect(container.textContent).not.toMatch(/[+−-]\d/);
  });
  it("scenario 3 (control): at high confidence the same payload does show a delta", () => {
    const { container } = render(<MetricCards sc={cards({ confidence: "high" })} trackedEntities={3} rendering={undefined} base="/p/alpha" />);
    expect(container.querySelectorAll("svg[class*=text-positive], [class*=text-positive] svg").length).toBeGreaterThanOrEqual(1);
    expect(container.textContent).toMatch(/\+3/);
  });
  it("scenario 4: null sentiment and null rendering quality read as an em dash, never 0", () => {
    const sc = cards({ metrics: { ...entry("x").metrics, sentiment_score: null, rendering_quality: null, mentions_total: 0 }, metrics_delta: { presence_rate: null, share_of_voice: null, sentiment_score: null, citation_share: null, rendering_quality: null } });
    render(<MetricCards sc={sc} trackedEntities={3} rendering={undefined} base="/p/alpha" />);
    for (const k of ["sentiment", "rendering_quality"] as const) {
      const card = screen.getByText(METRIC_COPY[k].label).closest("div.flex-col")!;
      expect(card.querySelector(".text-2xl")!.textContent).toBe("—");
    }
  });
});

describe("STORY-090 scenario 6 · the status pip", () => {
  const row = (over: Record<string, unknown>) => ({ id: "alpha", slug: "alpha", name: "Alpha", status: "active", discovery_status: "done", root_domain: "alpha.com", ...over });
  const pip = async () => (await screen.findByTitle("Run detail")) as HTMLAnchorElement;
  beforeEach(() => {
    projectHealth = null;
    path = "/p/alpha/overview";
    localStorage.clear();
    useLiveStore.getState().reset();
  });
  it("tracking when nothing is wrong", async () => {
    projectRow = row({});
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    expect((await pip()).textContent).toBe("tracking");
  });
  it("discovering while discovery runs", async () => {
    projectRow = row({ discovery_status: "running" });
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    expect((await pip()).textContent).toBe("discovering");
  });
  it("paused when the project is paused", async () => {
    projectRow = row({ status: "paused" });
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    await waitFor(async () => expect((await pip()).textContent).toMatch(/paused/i));
  });
  it("degraded names the affected engines; without a run param the pip links to the schedule section", async () => {
    projectRow = row({});
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    await pip();
    act(() => useLiveStore.setState({ degradedEngines: { gemini: { since: "2026-10-01T00:00:00Z", observedAt: 1 } } as never }));
    await waitFor(async () => expect((await pip()).textContent).toMatch(/degraded — Gemini/));
    expect((await pip()).getAttribute("href")).toMatch(/\/p\/alpha\/overview.*#scan-schedule$/);
  });
  // Per-project health from the contract we have (STORY-090 AC7): the engine status read is global, so a degraded engine this project does not run must not
  // colour this project's pip. The project's own failures (a per-project health read) are pending: lib/api/availability pendingContract.projectEngineHealth.
  it("AC7: an engine that is degraded but not in this project's engine set does not make the pip say degraded, and one that is in the set does", async () => {
    summaryEngines = [{ engine_key: "gemini" }, { engine_key: "chatgpt" }];
    projectRow = row({});
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    await pip();
    act(() => useLiveStore.setState({ degradedEngines: { claude: { since: "2026-10-01T00:00:00Z", observedAt: 1 } } as never }));
    await new Promise((r) => setTimeout(r, 50));
    expect((await pip()).textContent).toBe("tracking");
    act(() => useLiveStore.setState({ degradedEngines: { claude: { since: "2026-10-01T00:00:00Z", observedAt: 1 }, chatgpt: { since: "2026-10-01T00:00:00Z", observedAt: 2 } } as never }));
    await waitFor(async () => expect((await pip()).textContent).toMatch(/degraded — ChatGPT/));
    expect((await pip()).textContent).not.toMatch(/Claude/);
    summaryEngines = [];
  });
  // STORY-090 AC7/AC8 on the served read (GET /v1/projects/{id}/engine-health): the project's OWN health, with the state and since, replaces the narrowed global read.
  it("AC7: the pip reads the project's engine health: unavailable and degraded engines are named by their own word, healthy ones are not", async () => {
    projectHealth = [{ engine_key: "gemini", state: "healthy", since: null }, { engine_key: "chatgpt", state: "unavailable", since: "2026-10-01T00:00:00Z" }, { engine_key: "claude", state: "degraded", since: "2026-10-01T00:00:00Z" }];
    projectRow = row({});
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    await waitFor(async () => expect((await pip()).textContent).toBe("unavailable — ChatGPT"));
    expect((await pip()).getAttribute("title")).toBe("Run detail");
  });
  it("AC7: only degraded engines -> 'degraded — X'; all healthy -> tracking, even if the global status read names an engine", async () => {
    projectHealth = [{ engine_key: "gemini", state: "degraded", since: "2026-10-01T00:00:00Z" }];
    projectRow = row({});
    const { unmount } = render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    await waitFor(async () => expect((await pip()).textContent).toBe("degraded — Gemini"));
    unmount();
    projectHealth = [{ engine_key: "gemini", state: "healthy", since: null }];
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    await pip();
    act(() => useLiveStore.setState({ degradedEngines: { claude: { since: "2026-10-01T00:00:00Z", observedAt: 1 } } as never }));
    await new Promise((r) => setTimeout(r, 80));
    expect((await pip()).textContent).toBe("tracking");
  });
  it("AC7 (control): while the project's engine set is not known, a degraded engine is still shown, never hidden", async () => {
    summaryEngines = [];
    projectRow = row({});
    render(wrap(<ProjectChrome><p>c</p></ProjectChrome>));
    await pip();
    act(() => useLiveStore.setState({ degradedEngines: { claude: { since: "2026-10-01T00:00:00Z", observedAt: 1 } } as never }));
    await waitFor(async () => expect((await pip()).textContent).toMatch(/degraded — Claude/));
  });
});

describe("STORY-090 scenarios 9 and 10 · Top Three Levers", () => {
  const lever = (rank: number) => ({ rank, headline: `Plain lever ${rank}`, analysis: "Citation gaps", analysis_href: "sources", task: { label: "Open task", href: `plan?task=t${rank}` } });
  const digest = (over: Record<string, unknown>) => ({ sufficient: true, needs: null, levers: [], ...over }) as unknown as GeoDigest;
  const panel = (d: GeoDigest | undefined) => render(<TopLevers digest={d} loading={false} error={null} onRetry={() => undefined} base="/p/alpha" />);
  it("scenario 9: shows exactly three even when the payload carries five; each links to its analysis and to a task", () => {
    panel(digest({ levers: [1, 2, 3, 4, 5].map(lever) }));
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    for (const li of items) {
      const hrefs = within(li).getAllByRole("link").map((a) => a.getAttribute("href"));
      expect(hrefs).toContain("/p/alpha/sources");
      expect(hrefs.some((h) => h!.startsWith("/p/alpha/plan?task="))).toBe(true);
    }
    expect(screen.queryByText("Plain lever 4")).toBeNull();
  });
  it("scenario 10: with insufficient data it states what it needs and renders no lever, not even a padded one", () => {
    panel(digest({ sufficient: false, needs: "Needs 30 answers on at least two engines.", levers: [lever(1)] }));
    expect(screen.getByText("Needs 30 answers on at least two engines.")).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("STORY-090 scenarios 15, 16 and 17 · schedule header and the deep-scan control", () => {
  const panel = (over: { price?: number | null; available?: number | null; sc?: Scorecards; quota?: unknown } = {}) =>
    render(wrap(<SchedulePanel ws="w1" project={{ id: "p1", name: "Acme", prompts_active: 5 }} sc={over.sc ?? cards({}, [entry("gemini"), entry("chatgpt", { next_run_at: "2026-10-03T10:00:00Z" })])} price={over.price === undefined ? 100 : over.price} available={over.available === undefined ? 500 : over.available} quota={over.quota as never} prioritySubset={null} timeZone="UTC" />));
  it("scenario 15: each next scheduled run is marked included, 0 credits", () => {
    panel();
    expect(screen.getAllByText("included, 0 credits")).toHaveLength(2);
  });
  it("scenario 16: the flat price is in the control's label, and the balance beside it", () => {
    panel();
    expect(screen.getByRole("button", { name: /Run deep scan now — 100 credits/ })).toBeEnabled();
    expect(screen.getByText(/500 available/)).toBeInTheDocument();
  });
  it("scenario 16: the balance line uses the reference wording (FR-CST-01), the same quantity the cost modal states", () => {
    panel();
    expect(screen.getByText(/500 available · 5 more this cycle/)).toBeInTheDocument();
  });
  it("scenario 16: an unknown balance renders a dash and no affordability count, never 0", () => {
    panel({ available: null });
    const t = document.getElementById("scan-schedule")!.textContent!;
    expect(t).toMatch(/— available/);
    expect(t).not.toMatch(/\b0 more/);
    expect(t).not.toMatch(/more this cycle|covers \d/);
  });
  it("scenario 17: short of credits the control is disabled with the exact shortfall and a top-up link", () => {
    panel({ available: 60 });
    expect(screen.getByRole("button", { name: /Run deep scan now/ })).toBeDisabled();
    expect(screen.getByText(/Short by 40 credits/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Top up/ })).toHaveAttribute("href", "/settings/billing");
    expect(screen.getByText(METRIC_COPY.scheduled_tracking_continues)).toBeInTheDocument();
  });
  // STORY-090 AC19: the deep scans left THIS CYCLE, as a quota. Wallet divided by price is not a quota, so while no quota is served the panel keeps the reference
  // wording (pendingContract.deepScanQuota); once one is served it is stated as served, with the reset, and an unlimited plan is said to be unlimited.
  it("AC19: a served quota states what is left this cycle and when it resets, beside the balance", () => {
    panel({ quota: { limit: 3, used: 1, remaining: 2, resets_at: "2026-11-01T00:00:00Z" } });
    const t = document.getElementById("scan-schedule")!.textContent!;
    expect(t).toMatch(/2 of 3 deep scans left this cycle/);
    expect(t).toMatch(/resets Nov 01/);
    expect(t).toMatch(/500 available/);
    expect(t).not.toMatch(/more this cycle/);
  });
  it("AC19: none left is said as none, a zero that is a measurement; an unlimited plan says there is no limit; neither disables a control the server decides", () => {
    panel({ quota: { limit: 3, used: 3, remaining: 0, resets_at: "2026-11-01T00:00:00Z" } });
    expect(document.getElementById("scan-schedule")!.textContent).toMatch(/0 of 3 deep scans left this cycle/);
    expect(screen.getByRole("button", { name: /Run deep scan now/ })).toBeEnabled();
    cleanup();
    panel({ quota: { limit: null, used: 4, remaining: null, resets_at: "2026-11-01T00:00:00Z" } });
    expect(document.getElementById("scan-schedule")!.textContent).toMatch(/No limit on deep scans this cycle/);
  });
  it("the copy compares the deep scan with a scheduled run", () => {
    panel();
    expect(screen.getByText(/exactly like a scheduled run/)).toBeInTheDocument();
  });
});

describe("STORY-090 scenario 19 · a metric label opens its definition from the shared copy constants", () => {
  it("the popover text is METRIC_COPY's definition", async () => {
    render(<MetricLabel k="share_of_voice" />);
    await userEvent.click(screen.getByRole("button", { name: METRIC_COPY.share_of_voice.label }));
    expect(await screen.findByText(METRIC_COPY.share_of_voice.definition, { exact: false })).toBeInTheDocument();
  });
});
