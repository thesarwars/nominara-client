import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/plan" }));
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/settings", () => ({ getSubscription: vi.fn(async () => ({ ok: true, data: { provider: "stripe", status: "active", pending_plan_change: null }, wallet: null })), cancelPlanChange: vi.fn(), listAddons: vi.fn(async () => ({ ok: true, data: [], wallet: null })), addAddon: vi.fn(), removeAddon: vi.fn(), openBillingPortal: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ startCheckout: vi.fn() }));
import { PlanSettings } from "@/components/settings/PlanSettings";

const wallet = { data: { available: 1, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z" }, refetch: vi.fn() };
const wrap = () => render(<QueryClientProvider client={new QueryClient()}><PlanSettings /></QueryClientProvider>);
afterEach(cleanup);

describe("PlanSettings never claims Free when the entitlements did not load", () => {
  it("loading: says it is loading, not 'You're on Free'", () => {
    shell.value = { ws: "w1", wallet, ents: { data: undefined, isError: false, isPending: true, refetch: vi.fn() } };
    wrap();
    expect(screen.getByText(/loading your plan/i)).toBeTruthy();
    expect(screen.queryByText(/you're on/i)).toBeNull();
  });

  it("failed: says the plan could not be loaded with a retry, not 'You're on Free'", () => {
    shell.value = { ws: "w1", wallet, ents: { data: undefined, isError: true, isPending: false, refetch: vi.fn() } };
    wrap();
    expect(screen.getByText(/couldn.t load your plan/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
    expect(screen.queryByText(/you're on/i)).toBeNull();
  });

  it("loaded Business: says 'You're on Business'", () => {
    shell.value = { ws: "w1", wallet, ents: { data: { plan_key: "business", entitlement_version: 2, entitlements: {} }, isError: false, isPending: false, refetch: vi.fn() } };
    wrap();
    expect(screen.getByText(/you're on business/i)).toBeTruthy();
  });
});
