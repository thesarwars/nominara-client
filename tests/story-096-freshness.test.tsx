import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLIC_PLANS } from "./helpers/public-plans";
import { freshnessFor } from "@/lib/plans/freshness";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/plan" }));
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/settings", () => ({ getSubscription: vi.fn(async () => ({ ok: true, data: { provider: "stripe", status: "active", pending_plan_change: null }, wallet: null })), cancelPlanChange: vi.fn(), listAddons: vi.fn(async () => ({ ok: true, data: [], wallet: null })), addAddon: vi.fn(), removeAddon: vi.fn(), openBillingPortal: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ startCheckout: vi.fn() }));
const plans = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/plans", () => ({ getPublicPlans: plans.get }));
import { PlanSettings } from "@/components/settings/PlanSettings";

const wallet = { data: { available: 1, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z" }, refetch: vi.fn() };
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanSettings /></QueryClientProvider>);
const withEngines = () => {
  const body = structuredClone(PUBLIC_PLANS);
  body.engines = [
    { engine_key: "chatgpt", display_name: "ChatGPT", cadence_by_plan: { starter: { full: 4 }, growth: { full: 8 }, business: { full: 4, priority: 26 } } },
    { engine_key: "claude", display_name: "Claude", cadence_by_plan: { business: { full: 4 } } },
  ];
  return body;
};
beforeEach(() => {
  shell.value = { ws: "w1", wallet, ents: { data: { plan_key: "growth", entitlement_version: 2, entitlements: {} }, isError: false, isPending: false, refetch: vi.fn() } };
  plans.get.mockReset();
});
afterEach(cleanup);

describe("STORY-096 AC19: per-engine freshness in the plan comparison", () => {
  it("STORY-096 AC19: one row per published engine, each plan's cadence in words, and 'not scheduled' where the plan has no entry", async () => {
    plans.get.mockResolvedValue({ ok: true, data: withEngines(), wallet: null });
    wrap();
    const chat = (await screen.findByText("ChatGPT freshness")).closest("tr")!;
    const cells = within(chat).getAllByRole("cell").map((c) => c.textContent);
    // label, Yours (growth), free, starter, growth, business, enterprise
    expect(cells.slice(0, 7)).toEqual(["ChatGPT freshness", "twice weekly", "not scheduled", "weekly", "twice weekly", "daily", "not scheduled"]);
    const claude = screen.getByText("Claude freshness").closest("tr")!;
    expect(within(claude).getAllByRole("cell")[1]).toHaveTextContent("not scheduled");
    expect(within(claude).getAllByRole("cell")[5]).toHaveTextContent("weekly");
  });

  it("STORY-096 AC19: a priority subset is disclosed on the cell, not folded silently into the cadence", async () => {
    plans.get.mockResolvedValue({ ok: true, data: withEngines(), wallet: null });
    wrap();
    const chat = (await screen.findByText("ChatGPT freshness")).closest("tr")!;
    expect(within(chat).getByTitle("4 full + 26 priority runs per 30 days")).toHaveTextContent("daily");
  });

  it("STORY-096 AC19: an API that publishes no engines has no freshness rows at all", async () => {
    plans.get.mockResolvedValue({ ok: true, data: structuredClone(PUBLIC_PLANS), wallet: null });
    wrap();
    await screen.findByText("Price per month (USD)");
    expect(screen.queryByText(/freshness/i)).toBeNull();
  });

  it("STORY-096 AC19: an entry without a run count is unknown ('—'), never guessed", () => {
    expect(freshnessFor({ engine_key: "x", display_name: "X", cadence_by_plan: { growth: {} } }, "growth")).toEqual({ label: "—", detail: null });
  });
});
