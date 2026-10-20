import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntegrationsSettings } from "@/components/settings/IntegrationsSettings";
import type { ApiResult } from "@/lib/api/contract";

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/settings", () => ({ getGsc: vi.fn(), connectGsc: vi.fn(), disconnectGsc: vi.fn() }));
vi.mock("@/lib/session", () => ({ ent: () => true, useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({
    ws: "w1",
    ents: { data: {} },
    me: { data: { timezone: "UTC" } },
    projects: { isLoading: false, data: [{ id: "p1", name: "HubSpot", slug: "hubspot" }, { id: "p2", name: "Acme", slug: "acme" }] },
  }),
}));
import * as settings from "@/lib/api/settings";

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <IntegrationsSettings />
    </QueryClientProvider>,
  );

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe("Integrations settings layout", () => {
  it("connected: property, health and meta on one row; Disconnect asks first and keeps the history copy out of the button", async () => {
    s.getGsc.mockResolvedValue(ok({ connected: true, property: "sc-domain:hubspot.com", health: "healthy", last_sync_date: "2026-10-09" }) as never);
    s.disconnectGsc.mockResolvedValue(ok({}) as never);
    mount();
    expect(await screen.findByText("sc-domain:hubspot.com")).toBeTruthy();
    expect(screen.getByText("healthy")).toBeTruthy();
    expect(screen.getByText(/Google's data lags 2–3 days/)).toBeTruthy();
    const btn = screen.getByRole("button", { name: "Disconnect" });
    await userEvent.click(btn);
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("Disconnect Search Console?")).toBeTruthy();
    expect(within(dlg).getByText("Synced history is kept.")).toBeTruthy();
    expect(s.disconnectGsc).not.toHaveBeenCalled();
    await userEvent.click(within(dlg).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(s.disconnectGsc).toHaveBeenCalledTimes(1));
  });

  it("cancel leaves the connection alone", async () => {
    s.getGsc.mockResolvedValue(ok({ connected: true, property: "sc-domain:x.com", health: "healthy", last_sync_date: null }) as never);
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(s.disconnectGsc).not.toHaveBeenCalled();
  });

  it("not connected: a single primary Connect button", async () => {
    s.getGsc.mockResolvedValue(ok({ connected: false }) as never);
    s.connectGsc.mockResolvedValue(ok({ connected: false }) as never);
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /Connect/ }));
    expect(s.connectGsc).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
  });

  it("referral tracking: each project links to its Attribution page", async () => {
    s.getGsc.mockResolvedValue(ok({ connected: false }) as never);
    mount();
    const a = await screen.findByRole("link", { name: "Set up referral tracking for HubSpot" });
    expect(a.getAttribute("href")).toBe("/p/hubspot/attribution");
    expect(screen.getByRole("link", { name: "Set up referral tracking for Acme" }).getAttribute("href")).toBe("/p/acme/attribution");
  });
});
