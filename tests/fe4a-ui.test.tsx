import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Addon, ApiResult, Wallet } from "@/lib/api/contract";

/** Lane fe-4a: what the screens do with the now-served shapes. */
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/plan" }));

const shell = vi.hoisted(() => ({
  value: undefined as unknown,
}));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/lib/api/settings", () => ({
  listAddons: vi.fn(),
  addAddon: vi.fn(),
  removeAddon: vi.fn(),
  openBillingPortal: vi.fn(),
  getLedger: vi.fn(async () => ({ ok: true, data: [], wallet: null })),
  listCreditPacks: vi.fn(async () => ({ ok: true, data: [{ key: "pack_500", credits: 500, price_usd: "49" }], wallet: null })),
  listInvoices: vi.fn(),
  getUsage: vi.fn(),
  setAutoTopup: vi.fn(),
}));
vi.mock("@/lib/api/workspaces", () => ({ startCheckout: vi.fn() }));
vi.mock("@/components/settings/CreditPacks", () => ({ CreditPacks: () => null }));
import * as settings from "@/lib/api/settings";
import { BillingSettings } from "@/components/settings/BillingSettings";
import { PlanSettings } from "@/components/settings/PlanSettings";
import { FilterBar } from "@/components/project/ProjectChrome";
import { qk } from "@/lib/query/keys";
// Not a permissions test: the viewer is the owner, so the matrix enables every control here.
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data, wallet: null }) as ApiResult<T>;
let qc: QueryClient;
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
const addon = (kind: Addon["kind"], quantity: number): Addon => ({ id: "a1", kind, display_name: kind, purchasable: true, quantity, unit_price_usd: "15.00", grant: { projects: 0, prompt_slots: 0, seats: 1, statement: "+1 seat" }, active_from: "2026-10-01T00:00:00Z", active_until: null });
const change = (kind: Addon["kind"], q: number) => ({ kind, status: "pending" as const, quantity_requested: q, effective: q === 0 ? ("period_end" as const) : ("immediate" as const), effective_at: null, grant: { projects: 0, prompt_slots: 0, seats: 1, statement: "+1 seat" } });

beforeEach(() => {
  vi.clearAllMocks();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  shell.value = {
    ws: "w1",
    me: { data: { timezone: "UTC" } },
    projects: { data: [] },
    ents: { data: { plan_key: "growth", entitlements: { "seats.addon_allowed": { value: true, live: true }, "projects.addon_allowed": { value: true, live: true } } } },
    wallet: { data: { available: 100, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z", auto_topup: { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false } }, refetch: vi.fn() },
  };
});
afterEach(cleanup);

describe("NEW-A-1 fe-4a: add-ons on the Plan screen", () => {
  it("STORY-076b FE: one click on add a seat with 2 held sends quantity 1 (the API adds), and says the change is requested, not done (202 pending)", async () => {
    s.listAddons.mockResolvedValue(ok([addon("extra_seat", 2)]));
    s.addAddon.mockResolvedValue(ok(change("extra_seat", 3)));
    wrap(<PlanSettings />);
    const add = await screen.findByRole("button", { name: /add one extra seat/i });
    await waitFor(() => expect(screen.getByText("× 2")).toBeTruthy());
    await userEvent.click(add);
    await waitFor(() => expect(s.addAddon).toHaveBeenCalledWith("extra_seat", 1));
    expect(s.addAddon).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/shows here once billing confirms it/i)).toBeTruthy();
    expect(screen.getByText("× 2")).toBeTruthy();
  });

  it("STORY-076b FE: the catalog comes from GET /billing/addons: a kind not held shows its display name and price before it is bought; a non-purchasable kind is disabled and says why", async () => {
    const catalog = (kind: Addon["kind"], purchasable: boolean, price: string, name: string): Addon => ({ id: null, kind, display_name: name, purchasable, quantity: 0, unit_price_usd: price, grant: { projects: 1, prompt_slots: 25, seats: 0, statement: "+1 project" }, active_from: null, active_until: null });
    s.listAddons.mockResolvedValue(ok([catalog("extra_project", false, "49.00", "Additional project"), catalog("extra_seat", true, "15.00", "Additional seat")]));
    wrap(<PlanSettings />);
    expect(await screen.findByText("Additional seat")).toBeTruthy();
    expect(screen.getByText(/\$15\.00\/month/)).toBeTruthy();
    expect(screen.getByText(/\$49\.00\/month/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /add one extra project/i })).toBeDisabled();
    expect(screen.getByText(/not available on growth/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /add one extra seat/i })).toBeEnabled();
  });

  it("NEW-A-1 fe-4a: a kind that is not held is still offered at × 0, and Remove stays disabled", async () => {
    s.listAddons.mockResolvedValue(ok([addon("extra_seat", 2)]));
    wrap(<PlanSettings />);
    await screen.findByText("× 2");
    expect(screen.getByText("× 0")).toBeTruthy();
    expect(screen.getByRole("button", { name: /remove all extra projects/i })).toBeDisabled();
  });

  it("NEW-A-1 fe-4a: Remove deletes the whole add-on and says it is scheduled for the period end", async () => {
    s.listAddons.mockResolvedValue(ok([addon("extra_seat", 2)]));
    s.removeAddon.mockResolvedValue(ok(change("extra_seat", 0)));
    wrap(<PlanSettings />);
    await userEvent.click(await screen.findByRole("button", { name: /remove all extra seats/i }));
    await waitFor(() => expect(s.removeAddon).toHaveBeenCalledWith("extra_seat"));
    expect(await screen.findByText(/removal scheduled for the end of this billing period/i)).toBeTruthy();
  });
});

describe("NEW-A-1 fe-4a: Billing reads auto top-up from the wallet and shows served invoices", () => {
  beforeEach(() => {
    s.listInvoices.mockResolvedValue(
      ok([
        { id: "i1", number: "APX-202609", status: "paid", subtotal: "99.00", addon_amount: "0.00", credit_pack_amount: "0.00", total: "99.00", currency: "usd", period_start: "2026-09-01T00:00:00Z", period_end: "2026-10-01T00:00:00Z", hosted_invoice_url: "https://invoice.stripe.com/i/1", pdf_url: null, paid_at: null },
        { id: "i2", number: null, status: "draft", subtotal: "0.00", addon_amount: "0.00", credit_pack_amount: "0.00", total: "0.00", currency: "usd", period_start: "2026-10-01T00:00:00Z", period_end: "2026-11-01T00:00:00Z", hosted_invoice_url: null, pdf_url: null, paid_at: null },
      ]),
    );
    s.getUsage.mockResolvedValue(ok({ period_start: "2026-10-01T00:00:00Z", pdf_exports: { used: 1, cap: null }, share_links_active: 0 }));
  });

  it("NEW-A-1 fe-4a: no separate auto-top-up request; the wallet's auto_topup is the source, and a failed payment is named", async () => {
    (shell.value as { wallet: { data: Wallet } }).wallet.data = { ...(shell.value as { wallet: { data: Wallet } }).wallet.data, auto_topup: { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false, disabled_reason: "payment_failed" } };
    wrap(<BillingSettings />);
    expect(await screen.findByText(/last top-up payment failed/i)).toBeTruthy();
  });

  it("NEW-A-1 fe-4a: invoices show the number (a draft has none), the period, the total with its currency, and a status word", async () => {
    wrap(<BillingSettings />);
    const link = await screen.findByRole("link", { name: "APX-202609" });
    expect(link).toHaveAttribute("href", "https://invoice.stripe.com/i/1");
    expect(screen.getByText("99.00 USD")).toBeTruthy();
    expect(screen.getByText("Draft invoice")).toBeTruthy();
    expect(screen.getByText("draft")).toBeTruthy();
  });

  it("NEW-D-6 FE (checkpoint-4): the auto-top-up cap input allows 1 to 20, the contract's range, not 10", async () => {
    wrap(<BillingSettings />);
    await userEvent.click(await screen.findByRole("button", { name: "Set up" }));
    const cap = (await screen.findByText("At most per cycle")).closest("label")!.querySelector("input")!;
    expect(cap).toHaveAttribute("min", "1");
    expect(cap).toHaveAttribute("max", "20");
  });

  it("NEW-A-1 fe-4a: saving auto top-up folds the answer into the cached wallet (no wallet refetch)", async () => {
    s.setAutoTopup.mockResolvedValue(ok({ enabled: true, pack_key: "pack_500", threshold: 100, max_per_cycle: 2, used_this_cycle: 0, trigger_active: false }));
    qc.setQueryData(qk.wallet("w1"), { available: 100, auto_topup: { enabled: false } });
    wrap(<BillingSettings />);
    await userEvent.click(await screen.findByRole("button", { name: "Set up" }));
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(s.setAutoTopup).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((qc.getQueryData(qk.wallet("w1")) as Wallet).auto_topup.enabled).toBe(true));
  });
});

describe("NEW-A-14 AC3 (frontend half): the topic filter is hidden", () => {
  it("NEW-A-14 AC3: the filter bar offers timeframe and engines, and no topic control", () => {
    render(<FilterBar timeframe="30d" engines={[]} degraded={{}} retentionDays={null} onChange={() => undefined} />);
    expect(screen.getByRole("button", { name: /engines:/i })).toBeTruthy();
    expect(screen.queryByText(/topic/i)).toBeNull();
    expect(screen.queryByText(/topics apply/i)).toBeNull();
  });
});

describe("STORY-075b FE (checkpoint-5): the Invoices section has all four async states", () => {
  beforeEach(() => {
    s.getUsage.mockResolvedValue(ok({ period_start: "2026-10-01T00:00:00Z", pdf_exports: { used: 0, cap: null }, share_links_active: 0 }));
  });

  it("STORY-075b FE: a workspace never invoiced sees 'No invoices yet', not an empty section", async () => {
    s.listInvoices.mockResolvedValue(ok([]));
    wrap(<BillingSettings />);
    expect(await screen.findByText(/no invoices yet/i)).toBeTruthy();
  });

  it("STORY-075b FE: while invoices load the section shows a skeleton, not 'No invoices yet'", async () => {
    s.listInvoices.mockReturnValue(new Promise(() => {}));
    wrap(<BillingSettings />);
    await screen.findByText("Invoices");
    expect(screen.queryByText(/no invoices yet/i)).toBeNull();
    expect(document.querySelector('[data-testid="invoices-skeleton"]')).not.toBeNull();
  });

  it("STORY-075b FE: a failed GET /billing/invoices is an error with Retry, never read as 'no invoices'", async () => {
    s.listInvoices.mockResolvedValueOnce({ ok: false, status: 500, error: { code: "internal_error", message: "Invoices are unavailable.", request_id: "r" }, wallet: null } as ApiResult<never>);
    s.listInvoices.mockResolvedValueOnce(ok([]));
    wrap(<BillingSettings />);
    expect(await screen.findByText(/invoices are unavailable/i)).toBeTruthy();
    expect(screen.queryByText(/no invoices yet/i)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/no invoices yet/i)).toBeTruthy();
  });
});
