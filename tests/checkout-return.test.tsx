import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-075a FE (checkpoint-4): /settings/plan?checkout=success|cancel, polling GET /billing/entitlements until entitlement_version changes. */
const nav = vi.hoisted(() => ({ search: "checkout=success", push: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(nav.search), useRouter: () => ({ replace: vi.fn(), push: nav.push }), usePathname: () => "/settings/plan" }));
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
// A paid workspace not billed by Stripe (an operator comp) keeps hosted Checkout; STORY-184 moves only Stripe-billed ones in-app.
vi.mock("@/lib/api/settings", () => ({ getSubscription: vi.fn(async () => ({ ok: true, data: { provider: "operator", status: "active", pending_plan_change: null }, wallet: null })), cancelPlanChange: vi.fn(), listAddons: vi.fn(async () => ({ ok: true, data: [], wallet: null })), addAddon: vi.fn(), removeAddon: vi.fn(), openBillingPortal: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ startCheckout: vi.fn() }));
import * as workspaces from "@/lib/api/workspaces";
import { PlanSettings } from "@/components/settings/PlanSettings";

const refetch = vi.fn(async () => undefined);
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const setVersion = (v: number) => {
  shell.value = {
    ws: "w1",
    me: { data: { timezone: "UTC" } },
    projects: { data: [] },
    ents: { data: { plan_key: "starter", entitlement_version: v, entitlements: {} }, refetch },
    wallet: { data: { available: 100, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z" }, refetch: vi.fn() },
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  sessionStorage.clear();
  nav.search = "checkout=success";
  setVersion(5);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("STORY-075a FE: the checkout return state", () => {
  it("STORY-075a FE: ?checkout=success says the change is being confirmed, polls the entitlements, and does not claim the plan changed", async () => {
    wrap(<PlanSettings />);
    expect(await screen.findByText(/confirming your plan change/i)).toBeTruthy();
    expect(screen.queryByText(/plan changed/i)).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(4_100)));
    expect(refetch).toHaveBeenCalled();
  });

  it("STORY-075a FE: when entitlement_version changes it says the plan is updated and stops polling", async () => {
    const { rerender } = wrap(<PlanSettings />);
    await screen.findByText(/confirming your plan change/i);
    setVersion(6);
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <PlanSettings />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/your plan is updated/i)).toBeTruthy();
    refetch.mockClear();
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(refetch).not.toHaveBeenCalled();
  });

  it("STORY-075a FE: a version remembered at click time is the baseline, so a webhook that already landed reads as updated, not as stuck", async () => {
    sessionStorage.setItem("nominara.checkout-return", JSON.stringify({ ws: "w1", version: 4, at: Date.now() }));
    wrap(<PlanSettings />);
    expect(await screen.findByText(/your plan is updated/i)).toBeTruthy();
  });

  it("STORY-075a FE: ?checkout=cancel says nothing changed and never polls", async () => {
    nav.search = "checkout=cancel";
    wrap(<PlanSettings />);
    expect(await screen.findByText(/nothing was charged/i)).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(refetch).not.toHaveBeenCalled();
  });

  it("STORY-075a FE: with no return state an idle Plan screen never polls the entitlements", async () => {
    nav.search = "";
    wrap(<PlanSettings />);
    await screen.findByText(/you're on starter/i);
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(refetch).not.toHaveBeenCalled();
  });

  it("STORY-075a FE: Upgrade to a non-https checkout path navigates to it and does not toast 'Plan changed'", async () => {
    nav.search = "";
    vi.mocked(workspaces.startCheckout).mockResolvedValue({ ok: true, data: { checkout_url: "/settings/plan?checkout=success", session_id: "cs_1" }, wallet: null } as never);
    wrap(<PlanSettings />);
    const buttons = await screen.findAllByRole("button", { name: "Upgrade" });
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(buttons[0]!);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/settings/plan?checkout=success"));
    expect(screen.queryByText(/plan changed/i)).toBeNull();
    expect(JSON.parse(sessionStorage.getItem("nominara.checkout-return")!)).toMatchObject({ ws: "w1", version: 5 });
  });
});
