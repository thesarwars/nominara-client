import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolsHome } from "@/components/command-center/ToolsHome";
import { ToolsStrip } from "@/components/command-center/ToolsStrip";
import type { Entitlements, ToolCatalogEntry } from "@/lib/api/contract";
import { TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { mount, ok, shell } from "./helpers/story-095";

/** STORY-095 AC3 / scenario 2 on the served catalog (GET /v1/tools, STORY-078 AC23): the tile is disabled from the server's word, never a plan table of the client's own. */
const useShell = vi.fn();
const listTools = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWalletSink: () => undefined, useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/lib/api/tools", () => ({ listTools: (...a: unknown[]) => listTools(...a), listToolRuns: async () => ({ ok: true, data: [], wallet: null }), pinToolRun: vi.fn(), convertRun: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/tools", useSearchParams: () => new URLSearchParams() }));

const entry = (tool_key: string, over: Partial<ToolCatalogEntry> = {}) => ({ tool_key, pricing: { rate: "flat", credits: 10 }, enabled: true, unlocked_by_plan: null, modes: [], ...over }) as ToolCatalogEntry;
const KEYS = ["visibility_scan", "prompt_research", "competitor_finder", "aux_audit", "schema_builder", "compare_runs"];
const catalog = (over: Record<string, Partial<ToolCatalogEntry>> = {}) => KEYS.map((k) => entry(k, over[k]));

beforeEach(() => useShell.mockReturnValue(shell({})));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("STORY-095 scenario 2 (FR-DASH-08) from the served catalog", () => {
  it("a descriptor with enabled:false is a disabled tile naming the plan the server names; the others stay links", () => {
    const c = catalog({ competitor_finder: { enabled: false, unlocked_by_plan: { key: "growth", display_name: "Growth" } } });
    mount(<ToolsStrip available={5} catalog={c} />);
    const tile = screen.getByText("Competitor Finder").closest("[aria-disabled]")!;
    expect(tile.getAttribute("aria-disabled")).toBe("true");
    expect(tile.textContent).toContain("Requires the Growth plan");
    expect(tile.querySelector("a")).toBeNull();
    expect(screen.getAllByRole("link", { name: /Visibility Scan/ })).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
  });

  it("a disabled descriptor that no plan unlocks says so, without inventing a plan", () => {
    mount(<ToolsStrip available={5} catalog={catalog({ aux_audit: { enabled: false, unlocked_by_plan: null } })} />);
    expect(screen.getByText("AUX Audit").closest("[aria-disabled]")!.textContent).toContain("Not available on your plan");
  });

  it("no catalog (not loaded, or the read failed) is not a refusal: every tile is a link", () => {
    mount(<ToolsStrip available={5} />);
    expect(screen.getAllByRole("link").filter((a) => /\/tools\//.test(a.getAttribute("href") ?? ""))).toHaveLength(6);
  });

  it("no catalog, with entitlements that deny a tool: that tile is disabled (the fallback gate works)", () => {
    const gated = TOOL_SCHEDULE.map((t) => (t.key === "competitor_finder" ? { ...t, entitlement: "tools.competitor_finder" } : t));
    const ents = { plan_key: "free", entitlements: { "tools.competitor_finder": { value: false, live: true } } } as unknown as Entitlements;
    mount(<ToolsStrip available={5} ents={ents} tools={gated} unlockPlan={() => "starter"} />);
    const tile = screen.getByText("Competitor Finder").closest("[aria-disabled]")!;
    expect(tile.textContent).toContain("Requires the Starter plan");
  });

  it("a catalog with enabled:true wins over entitlements that deny the tool: the server's word is final", () => {
    const gated = TOOL_SCHEDULE.map((t) => (t.key === "competitor_finder" ? { ...t, entitlement: "tools.competitor_finder" } : t));
    const ents = { plan_key: "free", entitlements: { "tools.competitor_finder": { value: false, live: true } } } as unknown as Entitlements;
    mount(<ToolsStrip available={5} ents={ents} tools={gated} unlockPlan={() => "starter"} catalog={catalog()} />);
    expect(screen.getByText("Competitor Finder").closest("[aria-disabled]")).toBeNull();
    expect(screen.getByRole("link", { name: /Competitor Finder/ })).toBeTruthy();
  });

  it("a failed catalog read is not retried (demo mode has no /v1/tools) and disables nothing", async () => {
    listTools.mockResolvedValue({ ok: false, status: 404, error: { code: "not_found", message: "no", request_id: "" }, wallet: null });
    // A client with the library's DEFAULT retry policy (the shared mount helper turns retries off): the hook itself must opt out.
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToolsHome />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(listTools).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 1500));
    expect(listTools).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("link").filter((a) => /\/tools\/[a-z-]+$/.test(a.getAttribute("href") ?? "")).length).toBeGreaterThanOrEqual(6);
  });

  it("the launcher reads the catalog once and renders its disabled tile", async () => {
    listTools.mockResolvedValue(ok({ tools: catalog({ compare_runs: { enabled: false, unlocked_by_plan: { key: "starter", display_name: "Starter" } } }) }));
    mount(<ToolsHome />);
    const strip = within(screen.getByRole("region", { name: "Tools" }));
    await waitFor(() => expect(strip.getByText("Compare Runs").closest("[aria-disabled]")?.textContent).toContain("Requires the Starter plan"));
    expect(listTools).toHaveBeenCalledTimes(1);
  });
});
