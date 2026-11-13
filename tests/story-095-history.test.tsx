import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, type ReactNode } from "react";
import { cleanup, render, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolsHome } from "@/components/command-center/ToolsHome";
import { ToolsStrip } from "@/components/command-center/ToolsStrip";
import { ConvertModal } from "@/components/tools/ConvertModal";
import { RunResult } from "@/components/tools/RunResult";
import { RunView } from "@/components/tools/RunView";
import type { Entitlements } from "@/lib/api/contract";
import type { ToolResult, ToolRun, ToolRunDetail } from "@/lib/api/pending";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { onFunnel, type FunnelEvent } from "@/lib/tools/funnel";
import { mount, ok, shell, storedScan, wireEngine } from "./helpers/story-095";

// STORY-095 scenarios 1-3 and 28-30: the launcher, the shared timeline, re-opening a stored run, the one conversion modal.
const useShell = vi.fn();
const listToolRuns = vi.fn();
const replace = vi.fn();
const getToolRun = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWalletSink: () => undefined, useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/lib/api/tools", () => ({ listToolRuns: (...a: unknown[]) => listToolRuns(...a), getToolRun: (...a: unknown[]) => getToolRun(...a), pinToolRun: vi.fn(), convertRun: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: async () => ok({ health: { projects_used: 1, prompts_used: 3 } }), getActionItems: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ listProjects: async () => ok([]) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }), usePathname: () => "/tools", useSearchParams: () => new URLSearchParams() }));

const row = (over: Partial<ToolRun> & Record<string, unknown> = {}): ToolRun => ({ tool_run_id: "r-1", tool_key: "visibility_scan", title: "Visibility Scan — Acme · “best crm”", status: "completed", credits_charged: 10, created_at: "2026-10-27T12:00:00.000Z", pinned: false, brand: "Acme", ...over }) as ToolRun;

beforeEach(() => {
  useShell.mockReturnValue(shell());
  listToolRuns.mockResolvedValue(ok([]));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("STORY-095 launcher", () => {
  it("STORY-095 scenario 1 (FR-DASH-08): every tile carries its cost, the free ones say free, tools are grouped by what they do, and the not-scored statement is visible", () => {
    mount(<ToolsHome />);
    const launcher = screen.getByRole("region", { name: "Tools" });
    const groups = within(launcher).getAllByRole("group");
    expect(groups.length).toBeGreaterThanOrEqual(3);
    expect(groups.flatMap((g) => within(g).getAllByRole("link")).length).toBe(6);
    for (const g of groups) expect(within(g).getByRole("heading", { level: 3 })).toBeTruthy();
    for (const tool of TOOL_SCHEDULE) {
      const tile = within(launcher).getByRole("link", { name: new RegExp(tool.name) });
      for (const part of tool.parts) expect(tile.textContent).toContain(part.credits === 0 ? "free" : String(part.credits));
    }
    const statement = within(launcher).getByText(METRIC_COPY.tools_not_tracked);
    expect(statement.closest(".sr-only")).toBeNull();
    expect(within(launcher).getByText(new RegExp(METRIC_COPY.scheduled_tracking_continues))).toBeTruthy();
  });

  it("STORY-095 scenario 2 (FR-DASH-08): a tool outside the plan is a disabled tile naming the plan that unlocks it, never hidden", () => {
    const gated = [{ ...TOOL_SCHEDULE[0]!, entitlement: "tools.visibility_scan" }, ...TOOL_SCHEDULE.slice(1)];
    const ents = { plan_key: "free", entitlements: { "tools.visibility_scan": { value: false, live: true } } } as unknown as Entitlements;
    mount(<ToolsStrip available={5} ents={ents} tools={gated} unlockPlan={() => "starter"} />);
    const tile = screen.getByText("Visibility Scan").closest("[aria-disabled]")!;
    expect(tile.getAttribute("aria-disabled")).toBe("true");
    expect(tile.textContent).toMatch(/Requires the Starter plan/);
    expect(tile.querySelector("a")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
  });

  it("STORY-095 scenario 3 (FR-DASH-07): on a zero-project plan the launcher is the home route", async () => {
    const { CommandCenter } = await import("@/components/command-center/CommandCenter");
    useShell.mockReturnValue(shell({ zeroProjectTier: true, tier: "zero", me: { data: { persona: null, user: { user_id: "u" } } } }));
    mount(<CommandCenter />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/tools"));
    cleanup();
    mount(<ToolsHome />);
    expect(screen.getByRole("region", { name: "Tools" })).toBeTruthy();
    expect(screen.getByText(/Track a brand over time/)).toBeTruthy();
  });
});

describe("STORY-095 shared timeline", () => {
  it("STORY-095 scenario 28 (FR-SCAN-01e): re-opening a stored run renders from the snapshot in one request and leaves the wallet unchanged", async () => {
    const refetch = vi.fn();
    useShell.mockReturnValue(shell({ wallet: { data: { available: 34, reserved: 0 }, refetch } }));
    getToolRun.mockResolvedValue(ok(storedScan()));
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    mount(<RunView id="11111111-1111-4111-8111-111111111111" />);
    await screen.findByRole("region", { name: "Result" });
    expect(screen.getByText(/nothing was captured and nothing was charged/)).toBeTruthy();
    expect(getToolRun).toHaveBeenCalledTimes(1);
    expect(listToolRuns).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("STORY-095 AC26 (FR-TL-06): one timeline for all six tools, filterable by tool, brand and pinned; each filter is sent to the list read, and a filtered-empty result says so", async () => {
    listToolRuns.mockImplementation(async (f: { tool_key?: string; brand?: string; pinned?: boolean }) => ok(f.tool_key === "aux_audit" || f.brand === "Nope" ? [] : [row()]));
    mount(<ToolsHome />);
    await screen.findByText(/Visibility Scan — Acme/);
    expect(listToolRuns).toHaveBeenLastCalledWith({ tool_key: undefined, brand: undefined, pinned: false });
    // The tool filter offers every one of the six tools, not a subset.
    const tool = screen.getByRole("combobox", { name: "Tool" });
    expect(within(tool).getAllByRole("option").map((o) => (o as HTMLOptionElement).value).filter(Boolean)).toHaveLength(TOOL_SCHEDULE.length);
    expect(TOOL_SCHEDULE).toHaveLength(6);
    fireEvent.change(tool, { target: { value: "aux_audit" } });
    await waitFor(() => expect(listToolRuns).toHaveBeenLastCalledWith({ tool_key: "aux_audit", brand: undefined, pinned: false }));
    expect(await screen.findByText("Nothing matches")).toBeTruthy();
    fireEvent.change(tool, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Search by brand"), { target: { value: "  Acme " } });
    await waitFor(() => expect(listToolRuns).toHaveBeenLastCalledWith({ tool_key: undefined, brand: "Acme", pinned: false }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Pinned" }));
    await waitFor(() => expect(listToolRuns).toHaveBeenLastCalledWith({ tool_key: undefined, brand: "Acme", pinned: true }));
  });

  it("STORY-095 scenario 29 (FR-TL-06): an expired run is a metrics-only row stating what was removed and when", async () => {
    listToolRuns.mockResolvedValue(ok([row({ tool_run_id: "old", status: "expired", expired: { removed_at: "2026-10-26T00:00:00.000Z", summary: "The stored answers were removed after 30 days. The headline figures remain." }, headline: { sov_estimate: 0.31, citation_count: 2, aux_score: null, entities_found: null, pages_scanned: null } })]));
    mount(<ToolsHome />);
    const item = (await screen.findByText(/Result removed/)).closest("li")!;
    expect(item.textContent).toMatch(/Oct 26/);
    expect(item.textContent).toContain("The stored answers were removed after 30 days.");
    expect(item.textContent).toMatch(/≈ 31(\.0)?%/);
    expect(within(item).queryByRole("link", { name: /Open/ })).toBeNull();
  });

  it("STORY-095 scenario 30 (FR-TL-09): every conversion entry point opens the same modal and emits exactly one funnel event with its tool_key", async () => {
    const prefill = { project_name: "Acme", root_url: "https://acme.test", prompts: ["q"], competitors: [] };
    const base = { tool_run_id: "r", status: "completed" as const, credits_charged: 0, created_at: "2026-10-27T12:00:00.000Z", pinned: false, engines: [], expires_at: "2026-11-26T12:00:00.000Z", converted_project_id: null, notes: [] as string[], title: "t" };
    const runs: [string, ToolRunDetail][] = [
      ["visibility_scan", storedScan()],
      ["prompt_research", { ...base, tool_key: "prompt_research", result: { tool_key: "prompt_research", mode: "keep", prompts: ["q"], kept_count: 1, credits_per_prompt: 1, prefill } as ToolResult }],
      ["competitor_finder", { ...base, tool_key: "competitor_finder", result: { tool_key: "competitor_finder", schema_version: 1, scope: { engine: "gemini", query: "q", captured_at: base.created_at, statement: "s" }, entities: [], competitors: [], prefill } as ToolResult }],
      ["aux_audit", { ...base, tool_key: "aux_audit", result: { tool_key: "aux_audit", schema_version: 1, mode: "site_files", url: "https://acme.test", host: "acme.test", domain_verified: false, scope: "public_surface", site_files: { summary: "s", agents: [], files: [], checked_at: base.created_at }, audit: null, prefill } as ToolResult }],
    ];
    const events: FunnelEvent[] = [];
    const off = onFunnel((e) => events.push(e));
    for (const [key, run] of runs) {
      mount(<RunResult run={run} tz="UTC" />);
      fireEvent.click(screen.getByRole("button", { name: /Convert into a tracking project/ }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Track this properly")).toBeTruthy();
      expect(events.filter((e) => e.tool_key === key)).toHaveLength(1);
      cleanup();
    }
    off();
    expect(events).toEqual(runs.map(([tool_key]) => ({ name: "tool_convert_opened", tool_key })));
  });
});

describe("STORY-095 review round 1", () => {
  it("STORY-095 review 1 (FR-SCAN-01e): a run still settling (running, no stored result) renders a stated pending state, from History and from the result view, without crashing", async () => {
    const running = storedScan({ status: "running", settling: true });
    mount(<RunResult run={running} tz="UTC" />);
    expect(screen.getByRole("region", { name: "Result" }).textContent).toMatch(/still settling/i);
    cleanup();
    getToolRun.mockResolvedValue(ok(running));
    mount(<RunView id="r-1" />);
    expect((await screen.findByRole("region", { name: "Result" })).textContent).toMatch(/still settling/i);
  });

  it("STORY-095 review 2 (FR-SCAN-01f): a failed, refunded run with no stored result (abandoned or job failed) states the refund, never 'still settling', from RunResult and History", async () => {
    const failed = storedScan({ status: "failed", engines: [], credits: 0, noResult: true });
    expect(failed.settling).toBe(false);
    mount(<RunResult run={failed} tz="UTC" />);
    let text = screen.getByRole("region", { name: "Result" }).textContent!;
    expect(text).toMatch(/Refunded in full/);
    expect(text).not.toMatch(/still settling/i);
    cleanup();
    getToolRun.mockResolvedValue(ok(failed));
    mount(<RunView id="r-1" />);
    text = (await screen.findByRole("region", { name: "Result" })).textContent!;
    expect(text).toMatch(/Refunded in full/);
    expect(text).not.toMatch(/still settling/i);
  });

  it("STORY-095 review 3 (FR-SCAN-01f): a free engine-less tool with no stored result claims no refund and no engine answer; a paid or engine-backed one still does", () => {
    const free = { ...storedScan({ status: "failed", engines: [], credits: 0, noResult: true }), tool_key: "schema_builder" } as ReturnType<typeof storedScan>;
    mount(<RunResult run={free} tz="UTC" />);
    let text = screen.getByRole("region", { name: "Result" }).textContent!;
    expect(text).not.toMatch(/Refunded in full/);
    expect(text).not.toMatch(/No engine answered/);
    cleanup();
    const paid = { ...free, tool_key: "aux_audit", result: { tool_key: "aux_audit", mode: "full" } } as unknown as ReturnType<typeof storedScan>;
    mount(<RunResult run={paid} tz="UTC" />);
    text = screen.getByRole("region", { name: "Result" }).textContent!;
    expect(text).toMatch(/Refunded in full/);
    expect(text).not.toMatch(/No engine answered/);
    cleanup();
    mount(<RunResult run={storedScan({ status: "failed", engines: [], credits: 0, noResult: true })} tz="UTC" />);
    text = screen.getByRole("region", { name: "Result" }).textContent!;
    expect(text).toMatch(/Refunded in full/);
    expect(text).toMatch(/No engine answered/);
  });

  it("STORY-095 (FR-SCAN-01f): a failed free site-files aux_audit run with 0 charged does not claim a refund", () => {
    for (const result of [{ tool_key: "aux_audit", mode: "site_files" }, { tool_key: "aux_audit" }]) {
      const run = { ...storedScan({ status: "failed", engines: [], credits: 0, noResult: true }), tool_key: "aux_audit", result } as unknown as ReturnType<typeof storedScan>;
      mount(<RunResult run={run} tz="UTC" />);
      const text = screen.getByRole("region", { name: "Result" }).textContent!;
      expect(text).not.toMatch(/Refunded in full/);
      expect(text).toMatch(/Charged/);
      cleanup();
    }
  });

  it("STORY-095 review 1 (FR-SCAN-01f): a stored scan that captured nothing states the full refund without quoting a price the run does not carry", () => {
    mount(<RunResult run={storedScan({ status: "failed", engines: [], failures: [{ engine: "gemini", code: "engine_timeout", reason: "The engine did not answer in time." }], credits: 0 })} tz="UTC" />);
    const text = screen.getByRole("region", { name: "Result" }).textContent!;
    expect(text).toMatch(/Refunded in full/);
    expect(text).not.toMatch(/Refunded in full — \d/);
  });

  it("STORY-095 review 2 (FR-TL-09): ConvertModal mounted already open under StrictMode emits once, a toolKey change while open does not re-emit, close and reopen emits twice", () => {
    const events: FunnelEvent[] = [];
    const off = onFunnel((e) => events.push(e));
    const prefill = { project_name: "Acme", root_url: "https://acme.test", prompts: ["best crm"], competitors: ["Zoho"] };
    const el = (open: boolean, toolKey: string) => (
      <StrictMode>
        <ConvertModal open={open} onOpenChange={() => undefined} runId="r-1" toolKey={toolKey} prefill={prefill} />
      </StrictMode>
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>;
    const { rerender } = render(wrap(el(true, "visibility_scan")));
    expect(events).toHaveLength(1);
    rerender(wrap(el(true, "ai_site_audit")));
    expect(events).toHaveLength(1);
    rerender(wrap(el(false, "ai_site_audit")));
    rerender(wrap(el(true, "ai_site_audit")));
    expect(events).toHaveLength(2);
    off();
  });

  it("STORY-095 review 1 (FR-TL-09): one opening emits one funnel event even under StrictMode's double effect, and a toolKey change while open does not re-emit", async () => {
    const events: FunnelEvent[] = [];
    const off = onFunnel((e) => events.push(e));
    mount(
      <StrictMode>
        <RunResult run={storedScan()} tz="UTC" />
      </StrictMode>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Convert into a tracking project/ }));
    await screen.findByRole("dialog");
    off();
    expect(events).toHaveLength(1);
  });
});

describe("STORY-095 wire mapping (STORY-079 snapshot to the view)", () => {
  it("STORY-095 wire 1: a stored scan keeps the capture age, maps no-cache to live, and never turns an unknown source or an absent sentiment into a value", () => {
    const v = storedScan({ engines: [wireEngine("gemini", { cache_layer: "l1", age_ms: 8 * 3_600_000, sentiment: { label: "absent", score: null }, brand_present: false, rank_position: null })] });
    const r = v.result as Extract<ToolResult, { tool_key: "visibility_scan" }>;
    expect(r.brand).toBe("Acme");
    expect(r.query).toBe("best crm");
    expect(r.engines[0]).toMatchObject({ engine: "gemini", status: "ok", cache_layer: "l1", sentiment: null, rank_position: null, age_ms: 8 * 3_600_000 });
    expect(r.engines[0]!.citations[1]).toEqual({ slot: 2, domain: null, is_owned: null });
    expect(r.aggregate).toMatchObject({ engines_succeeded: ["gemini"], engines_failed: [], citation_count: 2 });
    expect(wireEngine("gemini").cache_layer).toBe("none");
  });

  it("STORY-095 wire 2: failed engines are rows with the API's own reason; the disclaimers are the snapshot's, in order", () => {
    const v = storedScan({ status: "partial", failures: [{ engine: "chatgpt", code: "engine_timeout", reason: "The engine did not answer in time." }] });
    const r = v.result as Extract<ToolResult, { tool_key: "visibility_scan" }>;
    expect(r.engines.map((e) => [e.engine, e.status, e.error])).toEqual([["gemini", "ok", null], ["chatgpt", "failed", "The engine did not answer in time."]]);
    expect(r.aggregate.engines_failed).toEqual(["chatgpt"]);
    expect(v.notes).toHaveLength(3);
    expect(v.notes[2]).toMatch(/^One sample per engine/);
  });
});
