import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VisibilityScan } from "@/components/tools/VisibilityScan";
import { mount, ok, shell, SAMPLE } from "./helpers/story-095";

// STORY-095 AC12 (owner decision 106d): the shared daily lookup meter is read from GET /v1/tools (workspace:read), so every member sees it, not only those who can read
// the wallet. `used` is today's count (0 with none), `cap` null is "the plan sets none" (never 0), and credits do not lift it.
const useShell = vi.fn();
const t = { estimate: vi.fn(), listTools: vi.fn(), streamTool: vi.fn() };
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({ estimateVisibilityScan: () => t.estimate(), listTools: () => t.listTools(), getToolRun: vi.fn(), convertRun: vi.fn() }));
vi.mock("@/lib/tools/sse", () => ({ streamTool: (...a: unknown[]) => t.streamTool(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const EST = { credits: 10, rate: "flat", engines: [{ engine_key: "gemini", display_name: "Gemini" }], engines_selectable: false, sample_statement: SAMPLE, wallet: { available: 34, available_after: 24, shortfall: 0 } };
const catalog = (over: Record<string, unknown> = {}) => ok({ tools: [], daily_lookups: { used: 7, cap: 20 }, daily_resets_at: "2026-10-28T00:00:00.000Z", ...over });
beforeEach(() => {
  useShell.mockReturnValue(shell({ ents: { data: { plan_key: "growth", entitlements: { "credits.lookups_per_day_max": { value: 3, live: true } } } } }));
  t.estimate.mockResolvedValue(ok(EST));
  t.listTools.mockResolvedValue(catalog());
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const form = async () => {
  mount(<VisibilityScan />);
  await screen.findByText(/Gemini/);
  return screen.getByRole("button", { name: /Run Visibility Scan/ }).closest("form")!;
};

describe("STORY-095 AC12: the daily lookup meter from GET /v1/tools", () => {
  it("scenario 10: before any run the surface shows 'N of M today' as its own limit, shared by every capture-backed tool, when it resets, and that credits do not lift it", async () => {
    const f = await form();
    await waitFor(() => expect(f.textContent).toMatch(/Daily scans: 7 of 20 today, shared by every capture-backed tool/));
    expect(f.textContent).toMatch(/resets Oct 28/);
    expect(f.textContent).toMatch(/buying credits does not lift it/);
    expect(t.listTools).toHaveBeenCalledTimes(1);
  });

  it("scenario 10: it is read from the catalog, not from the wallet, so a member who cannot read the wallet still sees it (the wallet's own daily field is ignored)", async () => {
    useShell.mockReturnValue(shell({ wallet: { data: { available: 34, reserved: 0, daily_lookups: { used: 99, cap: 100 } } } }));
    const f = await form();
    await waitFor(() => expect(f.textContent).toMatch(/Daily scans: 7 of 20 today/));
    expect(f.textContent).not.toMatch(/99 of 100/);
  });

  it("scenario 10: a plan with no daily cap (cap null, not 0) says so and still shows today's count; 0 used is a real zero", async () => {
    t.listTools.mockResolvedValue(catalog({ daily_lookups: { used: 4, cap: null } }));
    const f = await form();
    await waitFor(() => expect(f.textContent).toMatch(/Daily scans: 4 today, no daily cap on your plan/));
    expect(f.textContent).not.toMatch(/of 0/);
    cleanup();
    t.listTools.mockResolvedValue(catalog({ daily_lookups: { used: 0, cap: 20 } }));
    const g = await form();
    await waitFor(() => expect(g.textContent).toMatch(/Daily scans: 0 of 20 today/));
  });

  it("scenario 10: with no meter in the catalog (a failed read, or an older API) the plan's own cap is stated, and no count is invented", async () => {
    t.listTools.mockRejectedValue(new Error("down"));
    const f = await form();
    await waitFor(() => expect(f.textContent).toMatch(/Daily scans: up to 3 per day, shared by every capture-backed tool; buying credits does not lift it/));
    expect(f.textContent).not.toMatch(/\d+ of \d+ today/);
  });

  it("scenario 10: a refused run (daily_limit_reached) shows the meter's two counters apart, with the catalog's reset and no credit remedy", async () => {
    t.streamTool.mockResolvedValue({ ok: false, status: 429, problem: { code: "daily_limit_reached", message: "You've used all 20 scans for today.", request_id: "r", details: { action_code: "lookup" } } });
    const f = await form();
    await waitFor(() => expect(f.textContent).toMatch(/7 of 20 today/));
    fireEvent.change(screen.getByLabelText(/Brand or product/), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText(/Conversational query/), { target: { value: "best crm" } });
    fireEvent.click(screen.getByRole("button", { name: /Run Visibility Scan/ }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/Daily scans/).closest("li")!.textContent).toMatch(/7 of 20 used today/);
    expect(alert.textContent).toMatch(/buying credits will not lift it/);
  });
});
