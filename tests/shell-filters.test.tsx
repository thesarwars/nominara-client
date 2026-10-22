import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-086 State AC2/AC3 (scenarios 8, 9): the filter store persists PER PROJECT and mirrors into the URL, the URL is the
 * source of truth on load, and one filter change is one refetch of each filter-dependent payload that updates every widget.
 * The router mock is a real in-memory URL: replace() rewrites it and re-renders the subscribers, as Next's does.
 */
const nav = vi.hoisted(() => {
  const subs = new Set<() => void>();
  const state = { url: new URL("http://app.test/p/hubspot-crm/overview"), replace: null as unknown as ReturnType<typeof vi.fn> };
  return { subs, state };
});
vi.mock("next/navigation", () => {
  const snapshot = () => nav.state.url.href;
  const subscribe = (f: () => void) => (nav.subs.add(f), () => void nav.subs.delete(f));
  nav.state.replace = vi.fn((to: string) => {
    nav.state.url = new URL(to, "http://app.test");
    nav.subs.forEach((f) => f());
  });
  return {
    useRouter: () => ({ replace: nav.state.replace, push: vi.fn(), refresh: vi.fn() }),
    usePathname: () => (useSyncExternalStore(subscribe, snapshot, snapshot), nav.state.url.pathname),
    useSearchParams: () => (useSyncExternalStore(subscribe, snapshot, snapshot), new URLSearchParams(nav.state.url.search)),
    useParams: () => ({ project: nav.state.url.pathname.split("/")[2] }),
  };
});

const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ok({ active_workspace_id: "w1", timezone: "UTC", user: { name: "A", email: "a@x.test" } })),
  getEntitlements: vi.fn(async () => ok({ entitlements: {} })),
  getWallet: vi.fn(async () => ok({ available: 100, reserved: 0 })),
  getAccessGrants: vi.fn(async () => ok([])),
  listWorkspaces: vi.fn(async () => ok([])),
}));
vi.mock("@/lib/api/projects", () => ({
  listProjects: vi.fn(async () => ok([{ id: "p1", slug: "hubspot-crm", name: "HubSpot CRM", status: "active", discovery_status: "done", root_domain: "hubspot.com" }])),
  getRenderingQuality: vi.fn(async () => ok({ marker: "rendering" })),
}));
vi.mock("@/lib/api/analytics", () => ({
  getScorecards: vi.fn(async (_p: string, q: { timeframe: string }) => ok({ marker: `sc-${q.timeframe}`, engines: [], blended: { measured_cells: 1 } })),
  getGrowthMap: vi.fn(async (_p: string, q: { timeframe: string }) => ({ ...ok({ marker: `gm-${q.timeframe}`, series: [], timeframe: { from: "a", to: "b" } }), meta: { scoring_version: "v1" } })),
  getGeoDigest: vi.fn(async () => ok({ marker: "geo" })),
}));
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: vi.fn(async () => ok({ engines: [] })) }));
// The panels draw charts; here they are probes that print the payload they were handed, so "every widget updated" is observable.
vi.mock("@/components/overview/VisibilityPanel", () => ({ VisibilityPanel: ({ sc }: { sc: { marker: string } }) => <p data-testid="w-visibility">{sc.marker}</p> }));
vi.mock("@/components/overview/MetricCards", () => ({ MetricCards: ({ sc }: { sc: { marker: string } }) => <p data-testid="w-metrics">{sc.marker}</p> }));
vi.mock("@/components/overview/GrowthMapPanel", () => ({ GrowthMapPanel: ({ gm }: { gm?: { marker: string } }) => <p data-testid="w-growth">{gm?.marker ?? "loading"}</p> }));
vi.mock("@/components/overview/TopLevers", () => ({ TopLevers: ({ digest }: { digest?: { marker: string } }) => <p data-testid="w-levers">{digest?.marker ?? "loading"}</p> }));
vi.mock("@/components/overview/SchedulePanel", () => ({ SchedulePanel: () => null }));
import * as analytics from "@/lib/api/analytics";
import * as projects from "@/lib/api/projects";
import { Overview } from "@/components/overview/Overview";
import { ProjectChrome } from "@/components/project/ProjectChrome";
import { useProjectFilters } from "@/components/project/useProject";
import { useFilterStore } from "@/lib/stores/useFilterStore";

const goto = (path: string) => void (nav.state.url = new URL(path, "http://app.test"));
const wrap = (qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;

beforeEach(() => {
  localStorage.clear();
  useFilterStore.setState({ byProject: {} });
  goto("/p/hubspot-crm/overview");
  nav.state.replace.mockClear();
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("STORY-086 State AC2 (scenario 8): the URL is the source of truth on load", () => {
  it("STORY-086 scenario 8: a URL that carries filters wins over what this browser last remembered for the project", () => {
    useFilterStore.setState({ byProject: { "hubspot-crm": { timeframe: "7d", engines: ["gemini"], topics: [] } } });
    goto("/p/hubspot-crm/overview?tf=90d&engines=chatgpt");
    const { result } = renderHook(() => useProjectFilters("hubspot-crm"));
    expect(result.current.filters).toMatchObject({ timeframe: "90d", engines: ["chatgpt"] });
  });
  it("STORY-086 scenario 8: an explicit empty engines list in the URL means ALL engines, not the remembered subset", () => {
    useFilterStore.setState({ byProject: { "hubspot-crm": { timeframe: "7d", engines: ["gemini"], topics: [] } } });
    goto("/p/hubspot-crm/overview?tf=30d&engines=");
    const { result } = renderHook(() => useProjectFilters("hubspot-crm"));
    expect(result.current.filters.engines).toEqual([]);
  });
  it("STORY-086 scenario 8: a URL with no filters restores the project's remembered ones and echoes them into the URL once", () => {
    useFilterStore.setState({ byProject: { "hubspot-crm": { timeframe: "7d", engines: ["gemini"], topics: [] } } });
    renderHook(() => useProjectFilters("hubspot-crm"));
    expect(nav.state.replace).toHaveBeenCalledTimes(1);
    expect(nav.state.url.search).toContain("tf=7d");
    expect(nav.state.url.search).toContain("engines=gemini");
  });
  it("STORY-086 scenario 8: the memory is per project: one project's filters never colour another's view", () => {
    useFilterStore.setState({ byProject: { "hubspot-crm": { timeframe: "7d", engines: ["gemini"], topics: [] } } });
    goto("/p/acme-app/overview");
    const { result } = renderHook(() => useProjectFilters("acme-app"));
    expect(result.current.filters).toMatchObject({ timeframe: "30d", engines: [] });
  });
  it("STORY-086 scenario 8: changing a filter remembers it for that project only and writes the URL with ONE replace", () => {
    const { result } = renderHook(() => useProjectFilters("hubspot-crm"));
    nav.state.replace.mockClear();
    act(() => result.current.set({ timeframe: "90d", engines: ["claude"] }));
    expect(nav.state.replace).toHaveBeenCalledTimes(1);
    expect(nav.state.url.search).toContain("tf=90d");
    expect(useFilterStore.getState().byProject["hubspot-crm"]).toMatchObject({ timeframe: "90d", engines: ["claude"] });
    expect(useFilterStore.getState().byProject["acme-app"]).toBeUndefined();
  });
  it("STORY-086 scenario 8: the memory is persisted (survives a reload) under its own key", () => {
    useFilterStore.getState().remember("hubspot-crm", { timeframe: "7d", engines: [], topics: [] });
    expect(JSON.parse(localStorage.getItem("nominara.filters")!).state.byProject["hubspot-crm"].timeframe).toBe("7d");
  });
});

describe("STORY-086 State AC3 (scenario 9): one filter change is one refetch per payload and updates every widget", () => {
  it("STORY-086 scenario 9: changing the timeframe refetches scorecards and the Growth Map exactly once each, leaves the filter-independent payloads alone, and every widget shows the new data", async () => {
    goto("/p/hubspot-crm/overview?tf=30d");
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent("sc-30d"));
    await waitFor(() => expect(screen.getByTestId("w-growth")).toHaveTextContent("gm-30d"));
    await screen.findByTestId("w-levers");
    await waitFor(() => expect(screen.getByTestId("w-levers")).toHaveTextContent("geo"));
    const before = { sc: vi.mocked(analytics.getScorecards).mock.calls.length, gm: vi.mocked(analytics.getGrowthMap).mock.calls.length, geo: vi.mocked(analytics.getGeoDigest).mock.calls.length, rq: vi.mocked(projects.getRenderingQuality).mock.calls.length };
    expect(before).toEqual({ sc: 1, gm: 1, geo: 1, rq: 1 });

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Last 30 days/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Last 7 days/ }));

    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent("sc-7d"));
    await waitFor(() => expect(screen.getByTestId("w-growth")).toHaveTextContent("gm-7d"));
    // Every widget that reads the filtered scorecards moved together, from the single payload.
    expect(screen.getByTestId("w-metrics")).toHaveTextContent("sc-7d");
    expect(vi.mocked(analytics.getScorecards).mock.calls.length - before.sc).toBe(1);
    expect(vi.mocked(analytics.getGrowthMap).mock.calls.length - before.gm).toBe(1);
    // Not filter-dependent: not refetched by a filter change.
    expect(vi.mocked(analytics.getGeoDigest).mock.calls.length).toBe(before.geo);
    expect(vi.mocked(projects.getRenderingQuality).mock.calls.length).toBe(before.rq);
    expect(nav.state.url.search).toContain("tf=7d");
  });
});
