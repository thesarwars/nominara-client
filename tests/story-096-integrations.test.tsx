import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/lib/api/contract";

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/gsc", () => ({ getGscCorrelation: vi.fn(), getProjectGscConnection: vi.fn(), startGscOauth: vi.fn(), disconnectGsc: vi.fn(), syncGsc: vi.fn() }));
const gscAllowed = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/session", () => ({ ent: () => gscAllowed.value, useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "w1", ents: { data: {} }, me: { data: { timezone: "UTC" } }, projects: { isLoading: false, data: [{ id: "p1", name: "Acme", slug: "acme", root_domain: "acme.com" }] } }) }));
import * as settings from "@/lib/api/gsc";
import { minPlanFor, PLAN_NAME } from "@/lib/plans/snapshot";
import { IntegrationsSettings } from "@/components/settings/IntegrationsSettings";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <IntegrationsSettings />
    </QueryClientProvider>,
  );
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe("STORY-096 scenario 20: an integration outside the plan is a disabled card naming the plan", () => {
  it("scenario 20: without the entitlement the connect control is present, disabled, names the plan, and nothing is requested", () => {
    gscAllowed.value = false;
    mount();
    const gate = screen.getByRole("button", { name: /connect search console/i });
    expect(gate).toBeDisabled();
    const plan = PLAN_NAME[minPlanFor("integrations.gsc", (v) => v === true)!];
    const ids = (gate.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
    const described = ids.map((i) => document.getElementById(i)?.textContent ?? "").join(" ");
    expect(described).toContain(plan);
    expect(settings.getProjectGscConnection).not.toHaveBeenCalled();
  });
});

describe("STORY-096 scenario 21: no credential is displayed or returned after connecting", () => {
  it("scenario 21: after a reload the connected card shows health and the data frontier only, even if the response carried secret fields", async () => {
    gscAllowed.value = true;
    vi.mocked(settings.getProjectGscConnection).mockResolvedValue(ok({ connection: { id: "c1", project_id: "p1", property_url: "sc-domain:acme.com", property_type: "domain", health_status: "healthy", last_error: null, last_sync_date: "2026-10-09", last_sync_at: null, backfill_completed: true, frontier_note: "Google lags by days.", created_at: "2026-09-01T00:00:00.000Z" }, access_token: "ya29.SECRET-ACCESS", refresh_token: "1//SECRET-REFRESH", client_secret: "SECRET-CLIENT" }) as never);
    mount();
    expect(await screen.findByText(/healthy/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/SECRET|ya29|1\/\//);
    expect(document.querySelector("input[type=password], input[type=text], textarea")).toBeNull();
  });
});
