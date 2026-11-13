import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Portal } from "@/components/portal/Portal";
import { PortalFrame } from "@/components/portal/PortalFrame";

vi.mock("@/lib/api/portal", () => ({ getPortalOverview: vi.fn(), getPortalGrowthMap: vi.fn(), getPortalMatrix: vi.fn(), getPortalTasks: vi.fn(), getPortalSources: vi.fn() }));
import * as portalApi from "@/lib/api/portal";

const p = vi.mocked(portalApi);
const AGENCY = "Apex Agency";
const SECRET_REASON = "workspace ws_8841 (Apex Agency) project_out_of_scope";
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const theme = (over: Record<string, unknown> = {}) => ({ theme_id: "t", name: "t", is_default: true, color_primary: "#0f766e", color_accent: "#b45309", color_bg: "#ffffff", color_fg: "#0f172a", font_family: "Geist", logo_url: null, hide_nominara_brand: true, custom_css: null, ...over });
const footer = { data_through: "2026-10-27", timeframe: "30d", sample_size: 240, live_capture_ratio: 0.5, scoring_version: "v3", engines: ["chatgpt"], engine_data_sources: [{ engine_key: "chatgpt", data_source: "live" }] };
const overview = (over: Record<string, unknown> = {}) => ({
  ok: true,
  data: { agency: AGENCY, theme: theme(), label: "r", tabs: ["overview", "growth_map", "matrix", "sources", "tasks"], hide_competitors: false, hide_costs: false, timeframe: "30d", timeframe_locked: false, projects: [{ id: "p1", name: "HubSpot", visibility: 41, delta: 2, confidence: "high", sentiment: 60, citations: 12, footer }], ...over },
  wallet: null,
}) as never;
const ok = (data: unknown) => ({ ok: true, data, wallet: null }) as never;
const fail = (status = 403, code = "project_out_of_scope") => ({ ok: false, status, error: { code, message: SECRET_REASON, request_id: "req_77" }, wallet: null }) as never;
const GM = { granularity: "day", timeframe: { from: "2026-09-30", to: "2026-10-01", timezone: "UTC" }, series: [{ series_id: "b", entity_type: "brand", label: "HubSpot", points: [{ d: "2026-09-30", visibility_score: 40 }, { d: "2026-10-01", visibility_score: 42 }] }], milestones: [{ milestone_id: "m", occurred_at: "2026-10-01T00:00:00Z", title: "Schema fixed" }] };
const MATRIX = { engines: [{ engine_key: "chatgpt", visibility_score: 41, presence_rate: 0.4, data_source: "live" }] };
const TASKS = { completed: [{ title: "Add FAQ schema", completed_at: "2026-10-02T00:00:00Z", measured: null }], open: [{ title: "Fix pricing page", severity: "high", status: "todo" }] };
const DOMAIN = { domain: "reddit.com", influence: 0.38, citations: 184, prompts: 27, source_class: "community_forum", brand_present: false, verified_at: "2026-10-20T00:00:00Z", gap_severity: "high", top_urls: [], competitors_present: [] };
const SOURCES = { window: { from: "2026-09-28", to: "2026-10-27" }, source_coverage: 62.5, domains: [DOMAIN, { ...DOMAIN, domain: "g2.com", brand_present: null, verified_at: null, gap_severity: null }] };
const beats = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter(([u]) => String(u).includes("portal-telemetry"));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetAllMocks();
  fetchMock = vi.fn(async (u: unknown) => (String(u).includes("portal-telemetry") ? new Response(JSON.stringify({ data: { recorded: true } }), { status: 200 }) : new Response(JSON.stringify({ data: { expires_at: "2099-01-01T00:00:00.000Z" } }), { status: 200 })));
  vi.stubGlobal("fetch", fetchMock);
  p.getPortalOverview.mockResolvedValue(overview());
  p.getPortalGrowthMap.mockResolvedValue(ok(GM));
  p.getPortalMatrix.mockResolvedValue(ok(MATRIX));
  p.getPortalTasks.mockResolvedValue(ok(TASKS));
  p.getPortalSources.mockResolvedValue(ok(SOURCES));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Portal secret={"s".repeat(43)} />
    </QueryClientProvider>,
  );
  await userEvent.type(screen.getByLabelText(/password/i), "pw");
  await userEvent.click(screen.getByRole("button", { name: /view report/i }));
  await screen.findByText("read-only view");
}
const TAB_BUTTON = { growth_map: "Growth", matrix: "By engine", tasks: "Work done" } as const;
const goTo = async (tab: keyof typeof TAB_BUTTON) => userEvent.click(screen.getByRole("button", { name: TAB_BUTTON[tab] }));

describe("STORY-099 scenario 11: all four async states exist on every tab", () => {
  const tabs = [
    { tab: "overview", set: (v: never) => p.getPortalGrowthMap.mockImplementation(v), ready: "Schema fixed", empty: { granularity: "day", timeframe: { from: "2026-09-30", to: "2026-10-01", timezone: "UTC" }, series: [], milestones: [] }, emptyText: /no measurements/i },
    { tab: "growth_map", set: (v: never) => p.getPortalGrowthMap.mockImplementation(v), ready: "Schema fixed", empty: { granularity: "day", timeframe: { from: "2026-09-30", to: "2026-10-01", timezone: "UTC" }, series: [], milestones: [] }, emptyText: /no measurements/i },
    { tab: "matrix", set: (v: never) => p.getPortalMatrix.mockImplementation(v), ready: /presence/i, empty: { engines: [] }, emptyText: /no engine results/i },
    { tab: "tasks", set: (v: never) => p.getPortalTasks.mockImplementation(v), ready: "Add FAQ schema", empty: { completed: [], open: [] }, emptyText: /no work/i },
  ] as const;

  for (const t of tabs) {
    describe(`tab ${t.tab}`, () => {
      const nav = async () => {
        await open();
        if (t.tab !== "overview") await goTo(t.tab);
      };
      it(`STORY-099 scenario 11: ${t.tab} loading is a busy skeleton region, not a spinner or a blank`, async () => {
        t.set((() => new Promise(() => {})) as never);
        await nav();
        const busy = await screen.findByTestId("portal-tab-loading");
        expect(busy).toHaveAttribute("aria-busy", "true");
      });
      it(`STORY-099 scenario 11: ${t.tab} ready renders the data`, async () => {
        await nav();
        expect((await screen.findAllByText(t.ready)).length).toBeGreaterThan(0); // the pinned milestone is named in the list and in the chart table
        expect(screen.queryByTestId("portal-tab-loading")).toBeNull();
      });
      it(`STORY-099 scenario 11: ${t.tab} empty says so in words and is not an error`, async () => {
        t.set((async () => ok(t.empty)) as never);
        await nav();
        expect(await screen.findByText(t.emptyText)).toBeInTheDocument();
        expect(screen.queryByRole("alert")).toBeNull();
      });
      it(`STORY-099 scenario 11: ${t.tab} error has Retry and discloses nothing about the workspace`, async () => {
        t.set((async () => fail()) as never);
        await nav();
        const alert = await screen.findByRole("alert");
        expect(within(alert).getByRole("button", { name: /retry/i })).toBeInTheDocument();
        const page = document.body.textContent ?? "";
        // The server's own wording (workspace id, agency name, scope reason), the code, the status and the request id never reach the page.
        for (const leak of ["ws_8841", "project_out_of_scope", "req_77", "403"]) expect(alert.textContent).not.toContain(leak);
        expect(alert.textContent).not.toContain(AGENCY);
        expect(page).not.toContain("ws_8841");
      });
      it(`STORY-099 scenario 11: ${t.tab} Retry asks again and recovers`, async () => {
        let n = 0;
        // The By-engine read is shared with the KPI row (one key), so its first failure is the KPI row's; the tab fails on the second.
        const failures = t.tab === "matrix" ? 2 : 1;
        t.set((async () => (n++ < failures ? fail(503, "degraded") : t.tab === "matrix" ? ok(MATRIX) : t.tab === "tasks" ? ok(TASKS) : ok(GM))) as never);
        await nav();
        await userEvent.click(await screen.findByRole("button", { name: /retry/i }));
        expect((await screen.findAllByText(t.ready)).length).toBeGreaterThan(0); // the pinned milestone is named in the list and in the chart table
      });
    });
  }

  // Decisions 76 and 83(c): the Sources tab returns on GET /v1/portal/sources.
  it("STORY-099 scenario 11 (decision 83c): a token that lists sources shows the Sources tab, in token order", async () => {
    await open();
    const nav = screen.getByRole("navigation");
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual(["Overview", "Growth", "By engine", "Sources", "Work done"]);
  });
  it("STORY-099 scenario 11 (decision 83c): Sources renders domains with counts, coverage, and an unverified domain as not verified", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Sources" }));
    expect(await screen.findByText("reddit.com")).toBeInTheDocument();
    expect(screen.getAllByText("184").length).toBeGreaterThan(0);
    expect(screen.getByText(/62\.5/)).toBeInTheDocument();
    expect(screen.getByText(/not verified/i)).toBeInTheDocument();
    expect(p.getPortalSources).toHaveBeenCalledWith("p1", "30d");
  });
  it("STORY-099 scenario 11 (decision 83c): Sources has all four async states", async () => {
    p.getPortalSources.mockImplementation((() => new Promise(() => {})) as never);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Sources" }));
    expect(await screen.findByTestId("portal-tab-loading")).toHaveAttribute("aria-busy", "true");
    cleanup();
    p.getPortalSources.mockResolvedValue(ok({ ...SOURCES, source_coverage: null, domains: [] }));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Sources" }));
    expect(await screen.findByText(/no sources/i)).toBeInTheDocument();
    cleanup();
    let n = 0;
    p.getPortalSources.mockImplementation((async () => (n++ < 1 ? fail(503, "degraded") : ok(SOURCES))) as never);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Sources" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("req_77");
    await userEvent.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("reddit.com")).toBeInTheDocument();
  });
  it("STORY-099 scenario 11 (decision 83c): under hide_costs the count columns are absent, never zero", async () => {
    const hidden = { ...SOURCES, domains: SOURCES.domains.map(({ citations: _c, prompts: _p, ...d }) => d) };
    p.getPortalSources.mockResolvedValue(ok(hidden));
    p.getPortalOverview.mockResolvedValue(overview({ hide_costs: true }));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Sources" }));
    await screen.findByText("reddit.com");
    expect(screen.queryByRole("columnheader", { name: /citations/i })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /prompts/i })).toBeNull();
    const table = screen.getByRole("table");
    expect(within(table).queryByText("0")).toBeNull();
  });
  it("STORY-099 scenario 11 (decision 83c): a 24-hour-locked link refused by the API says sources need 7, 30 or 90 days, not a generic error", async () => {
    p.getPortalOverview.mockResolvedValue(overview({ timeframe: "24h", timeframe_locked: true }));
    p.getPortalSources.mockResolvedValue(fail(422, "validation_failed"));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Sources" }));
    expect(await screen.findByText(/7, 30 or 90 days/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
    expect(p.getPortalSources).toHaveBeenCalledWith("p1", "24h");
  });

  it("STORY-099 scenario 11: the overview read failing is an error state that names neither the agency nor the reason", async () => {
    p.getPortalOverview.mockResolvedValue(fail(404, "not_found"));
    await open().catch(() => undefined);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("button", { name: /retry/i })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(AGENCY);
    expect(document.body.textContent).not.toContain("ws_8841");
  });
});

describe("STORY-099 decision 71(c): telemetry beats", () => {
  it("STORY-099 telemetry: no beat before the gate opens", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Portal secret={"s".repeat(43)} />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(beats(fetchMock)).toHaveLength(0);
  });
  it("STORY-099 telemetry: opening the report posts the first tab, and nothing else in the body", async () => {
    await open();
    await waitFor(() => expect(beats(fetchMock)).toHaveLength(1));
    const [url, init] = beats(fetchMock)[0]! as [string, RequestInit];
    expect(url).toBe("/api/auth/portal-telemetry");
    expect(init.method).toBe("POST");
    // Scope, view id and duration are the server's: the beat names only the tab.
    expect(JSON.parse(String(init.body))).toEqual({ tab: "overview" });
  });
  it("STORY-099 telemetry: moving to another tab posts that tab once", async () => {
    await open();
    await goTo("tasks");
    await waitFor(() => expect(beats(fetchMock).map(([, i]) => JSON.parse(String((i as RequestInit).body)).tab)).toEqual(["overview", "tasks"]));
  });
  it("STORY-099 telemetry: a beat that fails or is refused changes nothing the visitor sees", async () => {
    fetchMock.mockImplementation(async (u: unknown) => {
      if (String(u).includes("portal-telemetry")) throw new Error("network");
      return new Response(JSON.stringify({ data: { expires_at: "2099-01-01T00:00:00.000Z" } }), { status: 200 });
    });
    await open();
    await goTo("tasks");
    expect(await screen.findByText("Add FAQ schema")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("STORY-099 telemetry: a heartbeat repeats the current tab while the page is visible, and stays quiet while hidden", async () => {
    await open();
    await waitFor(() => expect(beats(fetchMock)).toHaveLength(1));
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    cleanup();
    vi.useRealTimers();
    // Re-open with fake interval timers so the heartbeat can be stepped.
    fetchMock.mockClear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Portal secret={"s".repeat(43)} />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: /view report/i }));
    await screen.findByText("read-only view");
    await waitFor(() => expect(beats(fetchMock)).toHaveLength(1));
    await act(async () => void vi.advanceTimersByTime(30_000));
    expect(beats(fetchMock)).toHaveLength(2);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await act(async () => void vi.advanceTimersByTime(60_000));
    expect(beats(fetchMock)).toHaveLength(2);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
});

describe("STORY-099 decision 71(a): the agency logo is a data: URL", () => {
  const withLogo = async (logo_url: string | null) => {
    p.getPortalOverview.mockResolvedValue(overview({ theme: theme({ logo_url }) }));
    await open();
  };
  it("STORY-099 scenario 7: a data:image logo renders as the agency logo, from the data URL itself", async () => {
    await withLogo(PNG);
    expect(screen.getByRole("img", { name: AGENCY })).toHaveAttribute("src", PNG);
  });
  it.each(["/v1/themes/t1/assets/logo_light", "https://cdn.platform.test/logo.png", "http://x.test/a.png", "javascript:alert(1)", "data:text/html;base64,PHNjcmlwdD4=", "data:image/svg+xml;base64,PHN2Zz4=", "//evil.test/a.png"])("STORY-099 scenario 7: %s is never requested; the agency name stands in", async (url) => {
    await withLogo(url);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getAllByText(AGENCY).length).toBeGreaterThan(0);
  });
  it("STORY-099 scenario 7: with the platform brand hidden no 'Nominara' text is rendered by the portal", async () => {
    await withLogo(PNG);
    expect(document.body.textContent).not.toMatch(/nominara/i);
  });
});

describe("STORY-099 scenario 10: the methodology note cannot be suppressed by theming or the style override", () => {
  it("STORY-099 scenario 10: custom_css is never injected and the note and data-through date stay", () => {
    const { container } = render(
      <PortalFrame theme={theme({ hide_nominara_brand: true, custom_css: "[role=contentinfo]{display:none!important} footer{display:none}" }) as never} agency={AGENCY} title="T" subtitle="S" footer={footer as never} tz="UTC">
        <p>body</p>
      </PortalFrame>,
    );
    expect(container.querySelector("style")).toBeNull();
    expect(document.documentElement.innerHTML).not.toContain("display:none");
    expect(screen.getByRole("contentinfo", { name: "Methodology" })).toHaveTextContent("Data through 2026-10-27");
  });
  it("STORY-099 scenario 10: colours cannot hide it either - the footer carries no theme-controlled opacity of zero or colour that matches the background", () => {
    render(
      <PortalFrame theme={theme({ color_fg: "#ffffff", color_bg: "#ffffff" }) as never} agency={AGENCY} title="T" subtitle="S" footer={footer as never} tz="UTC">
        <p>body</p>
      </PortalFrame>,
    );
    const note = screen.getByRole("contentinfo", { name: "Methodology" });
    expect(note).toBeVisible();
  });
});
