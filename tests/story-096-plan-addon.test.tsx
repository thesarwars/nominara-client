import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Addon, ApiResult } from "@/lib/api/contract";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/plan" }));
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/lib/api/settings", () => ({ listAddons: vi.fn(), addAddon: vi.fn(), removeAddon: vi.fn(), openBillingPortal: vi.fn(), getSubscription: vi.fn(), cancelPlanChange: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ startCheckout: vi.fn() }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
import * as settings from "@/lib/api/settings";
import { PlanSettings } from "@/components/settings/PlanSettings";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data, wallet: null }) as ApiResult<T>;
const catalog = (kind: Addon["kind"], grant: Addon["grant"]): Addon => ({ id: null, kind, display_name: kind, purchasable: true, quantity: 0, unit_price_usd: "49.00", grant, active_from: null, active_until: null });
beforeEach(() => {
  vi.clearAllMocks();
  shell.value = {
    ws: "w1",
    me: { data: { timezone: "UTC" } },
    projects: { data: [] },
    ents: { data: { plan_key: "growth", entitlement_version: 1, entitlements: {} } },
    wallet: { data: { available: 100, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z" }, refetch: vi.fn() },
  };
});
afterEach(cleanup);
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PlanSettings />
    </QueryClientProvider>,
  );

describe("STORY-096 scenario 18: the extra-project add-on states its prompt-slot grant on the control", () => {
  it("scenario 18: the grant's prompt slots are on the control even when the server's statement does not name them", async () => {
    vi.mocked(settings.listAddons).mockResolvedValue(ok([catalog("extra_project", { projects: 1, prompt_slots: 25, seats: 0, statement: "+1 project" }), catalog("extra_seat", { projects: 0, prompt_slots: 0, seats: 1, statement: "+1 seat" })]));
    mount();
    const card = (await screen.findByText("extra_project")).closest("div.flex")!;
    expect(card.textContent).toMatch(/25 prompt slots/);
    expect(screen.getByText("extra_seat").closest("div.flex")!.textContent).not.toMatch(/prompt slot/i);
  });

  it("scenario 18: when the statement already names the slots they are not said twice", async () => {
    vi.mocked(settings.listAddons).mockResolvedValue(ok([catalog("extra_project", { projects: 1, prompt_slots: 25, seats: 0, statement: "+1 project with its own 25 prompt slots" }), catalog("extra_seat", { projects: 0, prompt_slots: 0, seats: 1, statement: "+1 seat" })]));
    mount();
    const card = (await screen.findByText("extra_project")).closest("div.flex")!;
    expect(card.textContent!.match(/prompt slots/g)).toHaveLength(1);
  });
});
