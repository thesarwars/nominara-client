import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolsHome } from "@/components/command-center/ToolsHome";
import { ToolsStrip } from "@/components/command-center/ToolsStrip";
import type { ToolCatalogEntry } from "@/lib/api/contract";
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

  it("the launcher reads the catalog once and renders its disabled tile", async () => {
    listTools.mockResolvedValue(ok({ tools: catalog({ compare_runs: { enabled: false, unlocked_by_plan: { key: "starter", display_name: "Starter" } } }) }));
    mount(<ToolsHome />);
    const strip = within(screen.getByRole("region", { name: "Tools" }));
    await waitFor(() => expect(strip.getByText("Compare Runs").closest("[aria-disabled]")?.textContent).toContain("Requires the Starter plan"));
    expect(listTools).toHaveBeenCalledTimes(1);
  });
});
