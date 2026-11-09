import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHECKOUT_POLL_MS } from "@/lib/billing/checkout-return";
import { useToasts } from "@/components/feedback/toast";
import { DOWNGRADE, fail, ok, SUBSCRIPTION, UPGRADE } from "./helpers/plan-change";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/plan" }));
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
const role = vi.hoisted(() => ({ value: "owner" as string | undefined }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner", null, () => role.value));
vi.mock("@/lib/api/settings", () => ({ listAddons: vi.fn(), addAddon: vi.fn(), removeAddon: vi.fn(), openBillingPortal: vi.fn(), getSubscription: vi.fn(), previewPlanChange: vi.fn(), changePlan: vi.fn(), cancelPlanChange: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ startCheckout: vi.fn() }));
vi.mock("@/lib/api/plans", async () => ({ getPublicPlans: async () => ({ ok: true, data: (await import("./helpers/public-plans")).PUBLIC_PLANS, wallet: null }) }));
import * as settings from "@/lib/api/settings";
import * as workspaces from "@/lib/api/workspaces";
import { PlanSettings } from "@/components/settings/PlanSettings";

const s = vi.mocked(settings);
const wallet = { data: { available: 1, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z" }, refetch: vi.fn() };
const setShell = (plan: string, version = 3, refetch: () => Promise<unknown> = vi.fn(async () => undefined)) =>
  (shell.value = { ws: "w1", me: { data: { timezone: "UTC" } }, wallet, ents: { data: { plan_key: plan, entitlement_version: version, entitlements: {} }, isError: false, isPending: false, refetch } });
let lastClient = new QueryClient();
const wrap = () => {
  lastClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={lastClient}><PlanSettings /></QueryClientProvider>);
};
const addons = [{ kind: "extra_project", display_name: "Additional project", purchasable: true, quantity: 0, unit_price_usd: "49.00", grant: { statement: "+1 project" } }, { kind: "extra_seat", display_name: "Additional seat", purchasable: true, quantity: 0, unit_price_usd: "15.00", grant: { statement: "+1 seat" } }];

beforeEach(() => {
  vi.resetAllMocks();
  role.value = "owner";
  useToasts.setState({ toasts: [] });
  s.listAddons.mockResolvedValue(ok(addons) as never);
  s.getSubscription.mockResolvedValue(ok(SUBSCRIPTION) as never);
  setShell("growth");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const useToastsBody = () => useToasts.getState().toasts.map((t) => t.body ?? "").join(" ");
const buttons = (name: RegExp) => screen.queryAllByRole("button", { name });

describe("STORY-184 plan page: which control each tier shows", () => {
  it("STORY-184 client: a paid Stripe workspace gets Upgrade above, Downgrade below, Cancel in billing portal on Free, Talk to us on Enterprise", async () => {
    wrap();
    await screen.findByRole("button", { name: /^upgrade/i });
    expect(buttons(/^upgrade/i)).toHaveLength(1); // Business
    expect(buttons(/^downgrade/i)).toHaveLength(1); // Starter
    expect(buttons(/cancel in billing portal/i)).toHaveLength(1); // Free
    expect(screen.getAllByRole("link", { name: /talk to us/i })).toHaveLength(1);
  });

  it("STORY-184 client: Upgrade opens the dialog and posts a preview; it never starts checkout (which would 409)", async () => {
    s.previewPlanChange.mockResolvedValue(ok(UPGRADE) as never);
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: /^upgrade/i }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(s.previewPlanChange).toHaveBeenCalledWith("business");
    expect(workspaces.startCheckout).not.toHaveBeenCalled();
  });

  it("STORY-184 client: Downgrade opens the dialog for the lower tier", async () => {
    s.previewPlanChange.mockResolvedValue(ok(DOWNGRADE) as never);
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: /^downgrade/i }));
    await screen.findByRole("dialog");
    expect(s.previewPlanChange).toHaveBeenCalledWith("starter");
  });

  it("STORY-184 owner decision 4: Free opens the billing portal, not a dialog", async () => {
    s.openBillingPortal.mockResolvedValue(ok({ portal_url: "https://billing.example/p" }) as never);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: /cancel in billing portal/i }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://billing.example/p", "_blank", "noopener"));
    expect(screen.queryByRole("dialog")).toBeNull();
    open.mockRestore();
  });

  it("STORY-184 client: a Free workspace keeps the checkout path and never reads the subscription", async () => {
    setShell("free");
    s.listAddons.mockResolvedValue(ok(addons) as never);
    vi.mocked(workspaces.startCheckout).mockResolvedValue(ok({ checkout_url: "/settings/plan?checkout=success", session_id: "s" }) as never);
    wrap();
    await userEvent.click((await screen.findAllByRole("button", { name: /^upgrade/i }))[0]!);
    await waitFor(() => expect(workspaces.startCheckout).toHaveBeenCalledWith("starter"));
    expect(s.getSubscription).not.toHaveBeenCalled();
    expect(buttons(/^downgrade/i)).toHaveLength(0);
  });

  it("STORY-184 client: an operator-comped workspace keeps the checkout path and gets no in-app Downgrade", async () => {
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, provider: "operator" }) as never);
    vi.mocked(workspaces.startCheckout).mockResolvedValue(ok({ checkout_url: "/settings/plan?checkout=success", session_id: "s" }) as never);
    wrap();
    await waitFor(() => expect(s.getSubscription).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole("button", { name: /^upgrade/i }));
    await waitFor(() => expect(workspaces.startCheckout).toHaveBeenCalledWith("business"));
    expect(buttons(/^downgrade/i)).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("STORY-184 client: while the subscription is unknown, no control can start checkout for a paid workspace", async () => {
    s.getSubscription.mockReturnValue(new Promise(() => undefined) as never);
    wrap();
    await screen.findByText(/you're on growth/i);
    expect(buttons(/^upgrade/i)).toHaveLength(0);
    expect(buttons(/^downgrade/i)).toHaveLength(0);
    expect(screen.getByText(/checking your billing/i)).toBeTruthy();
  });

  it("STORY-184 client: a failed subscription read says so with a retry, and still offers no checkout", async () => {
    s.getSubscription.mockResolvedValue(fail(500, "internal_error") as never);
    wrap();
    await screen.findByText(/couldn.t check your billing/i);
    expect(buttons(/^upgrade/i)).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(s.getSubscription).toHaveBeenCalledTimes(2));
  });
});

describe("STORY-184 permission: billing:write", () => {
  it("STORY-184 AC16: a member without billing:read/write sees the controls DISABLED with the reason, never hidden, and no false 'couldn't check'", async () => {
    role.value = "viewer";
    // What the API really does for this role: GET /billing/subscription is 403 (billing:read).
    s.getSubscription.mockResolvedValue(fail(403, "forbidden") as never);
    wrap();
    const up = await screen.findByRole("button", { name: /^upgrade/i });
    const down = screen.getByRole("button", { name: /^downgrade/i });
    const free = screen.getByRole("button", { name: /cancel in billing portal/i });
    for (const b of [up, down, free]) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
      const reason = b.getAttribute("aria-describedby");
      expect(reason && document.getElementById(reason)?.textContent).toMatch(/requires owner or admin access/i);
    }
    expect(screen.queryByText(/couldn.t check your billing/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
    expect(s.getSubscription).not.toHaveBeenCalled();
  });

  it("STORY-184 AC16: a 403 from the subscription read (role says allowed) is 'denied': disabled controls with a reason, never 'couldn't check' or a retry", async () => {
    s.getSubscription.mockResolvedValue(fail(403, "forbidden") as never);
    wrap();
    const up = await screen.findByRole("button", { name: /^upgrade/i });
    expect((up as HTMLButtonElement).disabled).toBe(true);
    const reason = up.getAttribute("aria-describedby");
    expect(reason && document.getElementById(reason)?.textContent).toMatch(/don.t have access to this workspace.s billing/i);
    expect(screen.queryByText(/couldn.t check your billing/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
  });

  it("STORY-184 AC16: an admin can act", async () => {
    role.value = "admin";
    wrap();
    expect(((await screen.findByRole("button", { name: /^upgrade/i })) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("STORY-019 AC1 plan page: every billing:write control reads the matrix", () => {
  const describedBy = (b: HTMLElement) => {
    const id = b.getAttribute("aria-describedby");
    return id ? document.getElementById(id)?.textContent ?? "" : "";
  };
  const held = [{ ...addons[0]!, quantity: 1 }, { ...addons[1]!, quantity: 1 }];

  it("STORY-019 AC1: on Free, a manager sees the checkout Upgrade DISABLED (not hidden) with the matrix reason, and no checkout starts", async () => {
    role.value = "manager";
    setShell("free");
    wrap();
    const ups = await screen.findAllByRole("button", { name: /^upgrade/i });
    expect(ups.length).toBeGreaterThan(0);
    for (const b of ups) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
      expect(describedBy(b)).toBe("Requires Owner or Admin access");
    }
    await userEvent.click(ups[0]!);
    expect(workspaces.startCheckout).not.toHaveBeenCalled();
  });

  it("STORY-019 AC1: on Free, an admin's checkout Upgrade stays enabled with no reason", async () => {
    role.value = "admin";
    setShell("free");
    wrap();
    const ups = await screen.findAllByRole("button", { name: /^upgrade/i });
    for (const b of ups) {
      expect((b as HTMLButtonElement).disabled).toBe(false);
      expect(b.getAttribute("aria-describedby")).toBeNull();
    }
  });

  it("STORY-019 AC1: a viewer sees add-on Add and Remove DISABLED with the matrix reason, and nothing is sent", async () => {
    role.value = "viewer";
    s.listAddons.mockResolvedValue(ok(held) as never);
    s.getSubscription.mockResolvedValue(fail(403, "forbidden") as never);
    wrap();
    const add = await screen.findByRole("button", { name: /add one extra project/i });
    await waitFor(() => expect(screen.getAllByText("× 1", { exact: false })).toHaveLength(2));
    const controls = [add, screen.getByRole("button", { name: /add one extra seat/i }), screen.getByRole("button", { name: /remove all extra projects/i }), screen.getByRole("button", { name: /remove all extra seats/i })];
    for (const b of controls) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
      expect(describedBy(b)).toBe("Requires Owner or Admin access");
    }
    await userEvent.click(add);
    expect(s.addAddon).not.toHaveBeenCalled();
    expect(s.removeAddon).not.toHaveBeenCalled();
  });

  it("STORY-019 AC1: an owner's add-on Add and Remove are enabled with no reason", async () => {
    s.listAddons.mockResolvedValue(ok(held) as never);
    wrap();
    const add = await screen.findByRole("button", { name: /add one extra project/i });
    await waitFor(() => expect((screen.getByRole("button", { name: /remove all extra projects/i }) as HTMLButtonElement).disabled).toBe(false));
    expect((add as HTMLButtonElement).disabled).toBe(false);
    expect(add.getAttribute("aria-describedby")).toBeNull();
  });

  it("STORY-019 AC1: a manager sees 'Manage subscription' (billing portal, billing:write) DISABLED with the matrix reason", async () => {
    role.value = "manager";
    setShell("free");
    wrap();
    const manage = await screen.findByRole("button", { name: /manage subscription/i });
    expect((manage as HTMLButtonElement).disabled).toBe(true);
    expect(describedBy(manage)).toBe("Requires Owner or Admin access");
    await userEvent.click(manage);
    expect(s.openBillingPortal).not.toHaveBeenCalled();
  });
});

describe("STORY-184 pending downgrade", () => {
  const pending = { direction: "downgrade", target_plan_key: "starter", effective_at: "2026-11-01T00:00:00.000Z" };
  beforeEach(() => s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, pending_plan_change: pending }) as never));

  it("STORY-184 AC17+AC19: shows 'Changes to Starter on Nov 1, 2026' with Cancel scheduled change, and disables plan and add-on controls with that reason", async () => {
    wrap();
    const banner = await screen.findByText(/changes to starter on nov 1, 2026/i);
    expect(banner).toBeTruthy();
    expect(screen.getByRole("button", { name: /cancel scheduled change/i })).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: /add one extra seat/i }) as HTMLButtonElement).disabled).toBe(true));
    for (const b of [...buttons(/^upgrade/i), ...buttons(/^downgrade/i), screen.getByRole("button", { name: /add one extra project/i })]) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getAllByText(/cancel the scheduled change first/i).length).toBeGreaterThan(0);
  });

  it("STORY-184 AC13: Cancel scheduled change sends the DELETE and re-reads the subscription", async () => {
    s.cancelPlanChange.mockResolvedValue(ok({ status: "cancelled", target_plan_key: "starter" }) as never);
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: /cancel scheduled change/i }));
    await waitFor(() => expect(s.cancelPlanChange).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(s.getSubscription.mock.calls.length).toBeGreaterThan(1));
  });

  it("STORY-184 AC13: 409 downgrade_already_effective says it already took effect and refreshes the plan", async () => {
    const refetch = vi.fn(async () => undefined);
    setShell("growth", 3, refetch);
    s.cancelPlanChange.mockResolvedValue(fail(409, "conflict", { reason: "downgrade_already_effective" }) as never);
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: /cancel scheduled change/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/already taken effect/i);
    await waitFor(() => expect(refetch).toHaveBeenCalled());
  });

  it("STORY-184 AC17: an upgrade awaiting confirmation is shown as confirming, with no cancel offered", async () => {
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, pending_plan_change: { direction: "upgrade", target_plan_key: "business", effective_at: null } }) as never);
    wrap();
    expect((await screen.findByText(/upgrade to business is being confirmed/i))).toBeTruthy();
    expect(buttons(/cancel scheduled change/i)).toHaveLength(0);
  });
});

describe("STORY-184 after the request: honest confirming", () => {
  const UPGRADED = { status: "pending", direction: "upgrade", target_plan_key: "business", effective: "immediate", effective_at: null };
  const rerenderWith = (view: ReturnType<typeof wrap>, plan: string, version: number, refetch: () => Promise<unknown>) => {
    setShell(plan, version, refetch);
    view.rerender(<QueryClientProvider client={lastClient}><PlanSettings /></QueryClientProvider>);
  };

  it("STORY-184 AC3: after a 202 the page says 'confirming', polls, stays confirming when only entitlement_version moves, and claims the plan only when plan_key is the target", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const refetch = vi.fn(async () => undefined);
    setShell("growth", 3, refetch);
    s.previewPlanChange.mockResolvedValue(ok(UPGRADE) as never);
    s.changePlan.mockResolvedValue(ok(UPGRADED) as never);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const view = wrap();
    await user.click(await screen.findByRole("button", { name: /^upgrade/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: /pay/i }));
    await user.click(await within(dialog).findByRole("button", { name: "Done" }));
    expect((await screen.findByText(/confirming/i)).textContent).not.toMatch(/your plan is updated/i);
    const subReads = s.getSubscription.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_MS + 100)));
    expect(refetch).toHaveBeenCalled();
    expect(s.getSubscription.mock.calls.length).toBeGreaterThan(subReads);
    // An unrelated webhook (an add-on, an operator override) moves the version: the plan is still Growth, so still confirming.
    rerenderWith(view, "growth", 4, refetch);
    await act(async () => void (await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_MS + 100)));
    expect(screen.queryByText(/your plan is updated/i)).toBeNull();
    expect(screen.getByText(/confirming/i)).toBeTruthy();
    // The server's plan is now the target: now, and only now, the page says it is updated.
    rerenderWith(view, "business", 5, refetch);
    await act(async () => void (await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_MS + 100)));
    expect(await screen.findByText(/your plan is updated/i)).toBeTruthy();
  });

  it("STORY-184 AC17: a downgrade is 'confirming' until the subscription names it as pending, then says scheduled (never 'updated')", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const refetch = vi.fn(async () => undefined);
    setShell("growth", 3, refetch);
    let scheduled = false;
    s.getSubscription.mockImplementation((async () => ok({ ...SUBSCRIPTION, pending_plan_change: scheduled ? { direction: "downgrade", target_plan_key: "starter", effective_at: "2026-11-01T00:00:00.000Z" } : null })) as never);
    s.previewPlanChange.mockResolvedValue(ok(DOWNGRADE) as never);
    s.changePlan.mockResolvedValue(ok({ status: "pending", direction: "downgrade", target_plan_key: "starter", effective: "period_end", effective_at: "2026-11-01T00:00:00.000Z" }) as never);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    wrap();
    await user.click(await screen.findByRole("button", { name: /^downgrade/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: /schedule downgrade/i }));
    await user.click(await within(dialog).findByRole("button", { name: "Done" }));
    expect(await screen.findByText(/confirming with billing/i)).toBeTruthy();
    expect(screen.queryByText(/your downgrade to starter is scheduled/i)).toBeNull();
    scheduled = true;
    await act(async () => void (await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_MS + 100)));
    expect(await screen.findByText(/your downgrade to starter is scheduled for nov 1, 2026/i)).toBeTruthy();
    expect(screen.queryByText(/your plan is updated/i)).toBeNull();
  });

  it("STORY-184 AC17: after a reload an upgrade the server reports as pending is polled (bounded), and the banner clears once the plan is the target", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const refetch = vi.fn(async () => undefined);
    setShell("growth", 3, refetch);
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, pending_plan_change: { direction: "upgrade", target_plan_key: "business", effective_at: null } }) as never);
    const view = wrap();
    await screen.findByText(/upgrade to business is being confirmed/i);
    const before = s.getSubscription.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_MS * 2 + 100)));
    expect(refetch).toHaveBeenCalled();
    expect(s.getSubscription.mock.calls.length).toBeGreaterThan(before);
    // It lands: the plan is the target and the server's subscription no longer carries the intent (the landed effect re-reads it).
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, plan_key: "business", pending_plan_change: null }) as never);
    rerenderWith(view, "business", 4, refetch);
    await act(async () => void (await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_MS + 100)));
    await waitFor(() => expect(screen.queryByText(/upgrade to business is being confirmed/i)).toBeNull());
  });

  it("STORY-184 AC12: cancel refused with plan_change_pending while an upgrade is charged does not say 'cancel it first'", async () => {
    s.getSubscription.mockResolvedValue(ok({ ...SUBSCRIPTION, pending_plan_change: { direction: "downgrade", target_plan_key: "starter", effective_at: null } }) as never);
    s.cancelPlanChange.mockResolvedValue(fail(409, "conflict", { reason: "plan_change_pending" }) as never);
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: /cancel scheduled change/i }));
    await waitFor(() => expect(useToastsBody()).toMatch(/being confirmed by billing.*contact support/i));
    expect(useToastsBody()).not.toMatch(/cancel it first/i);
  });
});
