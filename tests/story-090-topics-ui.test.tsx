import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-090 AC8 on the filter bar and on the real Overview + project chrome: the topic-cluster multi-select lists the project's topics, one change is ONE refetch of
 * scorecards and growth map each (both carry `topics`), the address carries it, a reload reproduces it, and the API's 400 reason sits beside the field.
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
  getTopics: vi.fn(async () => ok([{ topic_id: "t-pricing", label: "Pricing & value" }, { topic_id: "t-support", label: "Support quality" }])),
}));
type Q = { timeframe: string; topics?: string };
vi.mock("@/lib/api/analytics", () => ({
  getScorecards: vi.fn(async (_p: string, q: Q) => ok({ marker: `sc-${q.topics ?? "all"}`, engines: [], blended: { measured_cells: 1 } })),
  getGrowthMap: vi.fn(async (_p: string, q: Q) => ({ ...ok({ marker: `gm-${q.topics ?? "all"}`, series: [], timeframe: { from: "a", to: "b" } }), meta: { scoring_version: "v1" } })),
  getGeoDigest: vi.fn(async () => ok({ marker: "geo" })),
}));
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: vi.fn(async () => ok({ engines: [] })) }));
vi.mock("@/components/overview/VisibilityPanel", () => ({ VisibilityPanel: ({ sc }: { sc: { marker: string } }) => <p data-testid="w-visibility">{sc.marker}</p> }));
vi.mock("@/components/overview/MetricCards", () => ({ MetricCards: ({ sc }: { sc: { marker: string } }) => <p data-testid="w-metrics">{sc.marker}</p> }));
vi.mock("@/components/overview/GrowthMapPanel", () => ({ GrowthMapPanel: ({ gm }: { gm?: { marker: string } }) => <p data-testid="w-growth">{gm?.marker ?? "loading"}</p> }));
vi.mock("@/components/overview/TopLevers", () => ({ TopLevers: () => null }));
vi.mock("@/components/overview/SchedulePanel", () => ({ SchedulePanel: () => null }));
import * as analytics from "@/lib/api/analytics";
import { Overview } from "@/components/overview/Overview";
import { FilterBar, ProjectChrome } from "@/components/project/ProjectChrome";
import { useFilterStore } from "@/lib/stores/useFilterStore";

const goto = (path: string) => void (nav.state.url = new URL(path, "http://app.test"));
const wrap = (qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
const OPTIONS = [{ id: "t-pricing", label: "Pricing & value" }, { id: "t-support", label: "Support quality" }];

beforeEach(() => {
  localStorage.clear();
  useFilterStore.setState({ byProject: {} });
  goto("/p/hubspot-crm/overview?tf=30d");
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("STORY-090 AC8: the topic control", () => {
  it("AC8: it lists the project's topics, all checked while none is chosen, and choosing one sends exactly that selection", async () => {
    const onChange = vi.fn();
    render(<FilterBar timeframe="30d" engines={[]} topics={[]} topicOptions={OPTIONS} degraded={{}} retentionDays={null} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /topics: all 2/i }));
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(2);
    expect(screen.getByRole("menuitemcheckbox", { name: /Pricing & value/ })).toBeChecked();
    await userEvent.click(screen.getByRole("menuitemcheckbox", { name: /Support quality/ }));
    expect(onChange).toHaveBeenLastCalledWith({ topics: ["t-pricing"] });
  });

  it("AC8: with no topics to list there is no control (nothing to choose is not an empty menu)", () => {
    render(<FilterBar timeframe="30d" engines={[]} topics={[]} topicOptions={[]} degraded={{}} retentionDays={null} onChange={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /topics:/i })).toBeNull();
  });

  it("AC8: the API's reason is attached to the field as its description", () => {
    render(<FilterBar timeframe="30d" engines={[]} topics={["gone"]} topicOptions={OPTIONS} topicProblem="unknown topic id" degraded={{}} retentionDays={null} onChange={vi.fn()} />);
    const btn = screen.getByRole("button", { name: /topics: 1/i });
    expect(btn).toHaveAttribute("aria-invalid", "true");
    expect(btn).toHaveAccessibleDescription(/unknown topic id/);
  });
});

describe("STORY-090 AC8: the topic filter on the real Overview", () => {
  it("AC8: choosing a topic is one refetch of each payload carrying `topics`, the address carries it, and a reload reproduces the view", async () => {
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent("sc-all"));
    await waitFor(() => expect(screen.getByTestId("w-growth")).toHaveTextContent("gm-all"));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /topics: all 2/i }));
    const before = { sc: vi.mocked(analytics.getScorecards).mock.calls.length, gm: vi.mocked(analytics.getGrowthMap).mock.calls.length };
    await user.click(screen.getByRole("menuitemcheckbox", { name: /Support quality/ }));
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent("sc-t-pricing"));
    await waitFor(() => expect(screen.getByTestId("w-growth")).toHaveTextContent("gm-t-pricing"));
    expect(vi.mocked(analytics.getScorecards).mock.calls.length - before.sc).toBe(1);
    expect(vi.mocked(analytics.getGrowthMap).mock.calls.length - before.gm).toBe(1);
    expect(nav.state.url.searchParams.get("topics")).toBe("t-pricing");

    const url = nav.state.url.href;
    cleanup();
    localStorage.clear();
    useFilterStore.setState({ byProject: {} });
    goto(url);
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent("sc-t-pricing"));
    await waitFor(() => expect(screen.getByTestId("w-growth")).toHaveTextContent("gm-t-pricing"));
  });

  it("AC8: when the API refuses the selection with a 400 on `topics`, its reason is shown next to the field and the selection is kept", async () => {
    vi.mocked(analytics.getScorecards).mockImplementation(async (_p: string, q: Q) =>
      q.topics ? ({ ok: false, status: 400, error: { code: "validation_failed", message: "bad", request_id: "r", details: { issues: [{ path: ["topics"], message: "unknown topic id" }] } }, wallet: null } as never) : (ok({ marker: "sc-all", engines: [], blended: { measured_cells: 1 } }) as never),
    );
    goto("/p/hubspot-crm/overview?tf=30d&topics=gone");
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    const btn = await screen.findByRole("button", { name: /topics: 1/i });
    await waitFor(() => expect(btn).toHaveAttribute("aria-invalid", "true"));
    expect(btn).toHaveAccessibleDescription(/unknown topic id/);
    expect(nav.state.url.searchParams.get("topics")).toBe("gone");
  });
});
