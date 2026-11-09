import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GscActions } from "@/components/settings/GscProjectRow";
import { IntegrationsSettings } from "@/components/settings/IntegrationsSettings";
import type { ApiResult } from "@/lib/api/contract";

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/gsc", () => ({ getGscCorrelation: vi.fn(), startGscOauth: vi.fn(), disconnectGsc: vi.fn(), syncGsc: vi.fn() }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/session", () => ({ ent: () => true, useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({
    ws: "w1",
    ents: { data: {} },
    me: { data: { timezone: "UTC" } },
    projects: { isLoading: false, data: [{ id: "p1", name: "HubSpot", slug: "hubspot", root_domain: "hubspot.com" }, { id: "p2", name: "Acme", slug: "acme", root_domain: "acme.com" }] },
  }),
}));
import * as settings from "@/lib/api/gsc";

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
  it("each project has its own Search Console row", async () => {
    s.getGscCorrelation.mockResolvedValue(ok({ connected: false, health_status: null, frontier: null }) as never);
    mount();
    expect(await screen.findByRole("listitem", { name: "Search Console for HubSpot" })).toBeTruthy();
    expect(screen.getByRole("listitem", { name: "Search Console for Acme" })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByRole("button", { name: /connect/i })).toHaveLength(2));
  });

  it("cancel leaves the connection alone", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GscActions connectionId="c1" projectId="p1" ws="w1" />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(s.disconnectGsc).not.toHaveBeenCalled();
  });

  it("referral tracking: each project links to its Attribution page", async () => {
    s.getGscCorrelation.mockResolvedValue(ok({ connected: false, health_status: null, frontier: null }) as never);
    mount();
    const a = await screen.findByRole("link", { name: "Set up referral tracking for HubSpot" });
    expect(a.getAttribute("href")).toBe("/p/hubspot/attribution");
    expect(screen.getByRole("link", { name: "Set up referral tracking for Acme" }).getAttribute("href")).toBe("/p/acme/attribution");
  });
});
