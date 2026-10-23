import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEEP_VIEW } from "./helpers/downgrade-keep";
import { ok, SUBSCRIPTION } from "./helpers/plan-change";

/** STORY-077 D2 (client): the pending-downgrade banner is where the keep choice is opened; only billing:write may change it. */
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/plan" }));
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
const role = vi.hoisted(() => ({ value: "owner" as string | undefined }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner", null, () => role.value));
vi.mock("@/lib/api/settings", () => ({
  listAddons: vi.fn(),
  addAddon: vi.fn(),
  removeAddon: vi.fn(),
  openBillingPortal: vi.fn(),
  getSubscription: vi.fn(),
  previewPlanChange: vi.fn(),
  changePlan: vi.fn(),
  cancelPlanChange: vi.fn(),
  getDowngradeKeep: vi.fn(),
  setDowngradeKeep: vi.fn(),
}));
vi.mock("@/lib/api/workspaces", () => ({ startCheckout: vi.fn() }));
import * as settings from "@/lib/api/settings";
import { PlanSettings } from "@/components/settings/PlanSettings";

const s = vi.mocked(settings);
const wallet = { data: { available: 1, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z" }, refetch: vi.fn() };
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanSettings /></QueryClientProvider>);

beforeEach(() => {
  vi.resetAllMocks();
  role.value = "owner";
  shell.value = { ws: "w1", me: { data: { timezone: "UTC" } }, wallet, ents: { data: { plan_key: "growth", entitlement_version: 3, entitlements: {} }, isError: false, isPending: false, refetch: vi.fn() } };
  s.listAddons.mockResolvedValue(ok([]) as never);
  s.getDowngradeKeep.mockResolvedValue(ok(KEEP_VIEW) as never);
});
afterEach(() => cleanup());

describe("STORY-077 D2 · the pending-downgrade banner opens the keep choice", () => {
  it("a scheduled downgrade offers 'Choose what to keep', which opens the choice", async () => {
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, pending_plan_change: { direction: "downgrade", target_plan_key: "starter", effective_at: "2026-11-01T00:00:00.000Z" } }) as never);
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: /choose what to keep/i }));
    expect(await screen.findByRole("checkbox", { name: "Alpha" })).toBeTruthy();
    expect(s.getDowngradeKeep).toHaveBeenCalled();
  });

  it("no downgrade pending (an upgrade being confirmed): no keep choice", async () => {
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, pending_plan_change: { direction: "upgrade", target_plan_key: "business", effective_at: null } }) as never);
    wrap();
    await screen.findByText(/being confirmed by billing/i);
    expect(screen.queryByRole("button", { name: /choose what to keep/i })).toBeNull();
  });

  it("without billing access (a manager holds neither billing:read nor billing:write) the keep choice is never offered and nothing is read", async () => {
    role.value = "manager";
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, pending_plan_change: { direction: "downgrade", target_plan_key: "starter", effective_at: "2026-11-01T00:00:00.000Z" } }) as never);
    wrap();
    await screen.findAllByRole("link", { name: /talk to us/i }); // the plan page has rendered
    expect(screen.queryByRole("button", { name: /choose what to keep/i })).toBeNull();
    expect(s.getDowngradeKeep).not.toHaveBeenCalled();
  });
});
