import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-090 AC8/AC9 on the real Overview and project chrome (the API accepts a range since the batch15/api re-pin): choosing Custom,
 * applying two dates inside the retention window is ONE refetch of each filter-dependent payload carrying the dates, the address carries them, and a reload
 * from that address reproduces the same view. The router mock is a real in-memory URL.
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
  getEntitlements: vi.fn(async () => ok({ entitlements: { "retention.rollups_days": { value: 395, live: true } } })),
  getWallet: vi.fn(async () => ok({ available: 100, reserved: 0 })),
  getAccessGrants: vi.fn(async () => ok([])),
  listWorkspaces: vi.fn(async () => ok([])),
}));
vi.mock("@/lib/api/projects", () => ({
  listProjects: vi.fn(async () => ok([{ id: "p1", slug: "hubspot-crm", name: "HubSpot CRM", status: "active", discovery_status: "done", root_domain: "hubspot.com" }])),
  getRenderingQuality: vi.fn(async () => ok({ marker: "rendering" })),
}));
vi.mock("@/lib/api/analytics", () => ({
  getScorecards: vi.fn(async (_p: string, q: { timeframe: string; from?: string; to?: string }) => ok({ marker: `sc-${q.timeframe}${q.from ? `-${q.from}-${q.to}` : ""}`, engines: [], blended: { measured_cells: 1 } })),
  getGrowthMap: vi.fn(async (_p: string, q: { timeframe: string; from?: string; to?: string }) => ({ ...ok({ marker: `gm-${q.timeframe}${q.from ? `-${q.from}-${q.to}` : ""}`, series: [], timeframe: { from: "a", to: "b" } }), meta: { scoring_version: "v1" } })),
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
import { Overview } from "@/components/overview/Overview";
import { ProjectChrome } from "@/components/project/ProjectChrome";
import { useFilterStore } from "@/lib/stores/useFilterStore";
import { rangeBounds } from "@/lib/filters/custom-range";

const goto = (path: string) => void (nav.state.url = new URL(path, "http://app.test"));
const wrap = (qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => {
  localStorage.clear();
  useFilterStore.setState({ byProject: {} });
  goto("/p/hubspot-crm/overview?tf=30d");
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("STORY-090 AC9: the custom range end to end", () => {
  it("scenario 7/8: choosing Custom and applying a range inside retention is one refetch per payload, carried in the URL; a reload from that URL reproduces it", async () => {
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent("sc-30d"));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Last 30 days/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Custom range/ }));
    const picker = await screen.findByRole("group", { name: "Custom range" });
    const from = day(40);
    const to = day(10);
    // Wait for the entitlement: until the retention limit is known the picker will not accept a range.
    await waitFor(() => expect((picker.querySelector("input[type=date]") as HTMLInputElement).min).toBe(rangeBounds(395, day(0)).earliest));
    fireEvent.change(within(picker).getByLabelText("From"), { target: { value: from } });
    fireEvent.change(within(picker).getByLabelText("To"), { target: { value: to } });
    const before = { sc: vi.mocked(analytics.getScorecards).mock.calls.length, gm: vi.mocked(analytics.getGrowthMap).mock.calls.length };
    await user.click(within(picker).getByRole("button", { name: "Apply range" }));
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent(`sc-custom-${from}-${to}`));
    await waitFor(() => expect(screen.getByTestId("w-growth")).toHaveTextContent(`gm-custom-${from}-${to}`));
    expect(screen.getByTestId("w-metrics")).toHaveTextContent(`sc-custom-${from}-${to}`);
    expect(vi.mocked(analytics.getScorecards).mock.calls.length - before.sc).toBe(1);
    expect(vi.mocked(analytics.getGrowthMap).mock.calls.length - before.gm).toBe(1);
    expect(nav.state.url.searchParams.get("tf")).toBe("custom");
    expect([nav.state.url.searchParams.get("from"), nav.state.url.searchParams.get("to")]).toEqual([from, to]);
    // Section links carry the range, so the view survives a move to another section.
    expect(screen.getByRole("link", { name: "Prompts" }).getAttribute("href")).toContain(`from=${from}&to=${to}`);

    // A recipient with no local memory opens the same address.
    const url = nav.state.url.href;
    cleanup();
    localStorage.clear();
    useFilterStore.setState({ byProject: {} });
    vi.clearAllMocks();
    goto(url);
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent(`sc-custom-${from}-${to}`));
    await waitFor(() => expect(screen.getByTestId("w-growth")).toHaveTextContent(`gm-custom-${from}-${to}`));
  });

  it("scenario 7: a preset after a custom range drops the dates from the address, and the queries carry none", async () => {
    const from = day(40);
    const to = day(10);
    goto(`/p/hubspot-crm/overview?tf=custom&from=${from}&to=${to}`);
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent(`sc-custom-${from}-${to}`));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Custom range/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Last 7 days/ }));
    await waitFor(() => expect(screen.getByTestId("w-visibility")).toHaveTextContent("sc-7d"));
    expect(nav.state.url.searchParams.has("from")).toBe(false);
    expect(nav.state.url.searchParams.has("to")).toBe(false);
    expect(vi.mocked(analytics.getScorecards).mock.calls.at(-1)![1]).not.toHaveProperty("from");
  });

  it("AC9: when the API refuses a range with a 400, its reason is shown next to the field it names, and the dates typed are kept (never clamped)", async () => {
    const reason = "from is before your plan's retention: the earliest day available is 2025-09-27 (395 days)";
    vi.mocked(analytics.getScorecards).mockImplementation(async (_p: string, q: { timeframe: string; from?: string }) =>
      q.timeframe === "custom" ? ({ ok: false, status: 400, error: { code: "validation_failed", message: reason, request_id: "r", details: { issues: [{ path: ["from"], message: reason }] } }, wallet: null } as never) : ({ ok: true, status: 200, data: { marker: `sc-${q.timeframe}`, engines: [], blended: { measured_cells: 1 } }, wallet: null } as never),
    );
    const from = day(40);
    const to = day(10);
    goto(`/p/hubspot-crm/overview?tf=custom&from=${from}&to=${to}`);
    render(<ProjectChrome><Overview /></ProjectChrome>, { wrapper: wrap() });
    const picker = await screen.findByRole("group", { name: "Custom range" });
    const fromInput = within(picker).getByLabelText("From") as HTMLInputElement;
    await waitFor(() => expect(fromInput).toHaveAttribute("aria-invalid", "true"));
    expect(fromInput).toHaveAccessibleDescription(/the earliest day available is 2025-09-27/);
    expect(fromInput.value).toBe(from);
    expect(within(picker).getByLabelText("To")).not.toHaveAttribute("aria-invalid", "true");
  });
});
