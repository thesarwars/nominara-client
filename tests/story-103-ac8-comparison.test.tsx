import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLIC_PLANS } from "./helpers/public-plans";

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
const clone = () => structuredClone(PUBLIC_PLANS);
beforeEach(() => {
  shell.value = { ws: "w1", wallet, ents: { data: { plan_key: "growth", entitlement_version: 2, entitlements: {} }, isError: false, isPending: false, refetch: vi.fn() } };
  plans.get.mockReset();
});
afterEach(cleanup);

describe("STORY-103 AC8: the in-app plan comparison reads GET /v1/public/plans", () => {
  it("AC8: a value the API serves is the value shown, not the bundled snapshot's", async () => {
    const body = clone();
    body.plans.find((p) => p.key === "starter")!.entitlements["price.monthly_usd"] = 61;
    plans.get.mockResolvedValue({ ok: true, data: body, wallet: null });
    wrap();
    const row = (await screen.findByText("Price per month (USD)")).closest("tr")!;
    expect(within(row).getByText("61")).toBeTruthy();
    expect(within(row).queryByText("49")).toBeNull();
  });

  it("AC8: a key the API does not publish (not live) has no row, however the snapshot values it", async () => {
    const body = clone();
    for (const p of body.plans) delete p.entitlements["integrations.gsc"];
    plans.get.mockResolvedValue({ ok: true, data: body, wallet: null });
    wrap();
    await screen.findByText("Price per month (USD)");
    expect(screen.queryByText("Google Search Console")).toBeNull();
  });

  it("AC8: the served body renders every comparison row it carries", async () => {
    plans.get.mockResolvedValue({ ok: true, data: clone(), wallet: null });
    wrap();
    expect(await screen.findByText("Google Search Console")).toBeTruthy();
  });

  it("AC8: while loading it holds the table's place; on failure it says so with a retry, and shows no snapshot values", async () => {
    plans.get.mockRejectedValue(new Error("down"));
    wrap();
    expect(await screen.findByText(/couldn.t load the plan comparison/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
    expect(screen.queryByText("Price per month (USD)")).toBeNull();
  });
});
