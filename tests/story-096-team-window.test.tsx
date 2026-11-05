import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TeamSettings } from "@/components/settings/TeamSettings";
import { useToasts } from "@/components/feedback/toast";
import type { ApiResult } from "@/lib/api/contract";

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/settings", () => ({ changeRole: vi.fn(), listInvitations: vi.fn(), removeMember: vi.fn(), revokeInvitation: vi.fn(), transferOwnership: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ inviteMember: vi.fn(), listMembers: vi.fn() }));
vi.mock("@/components/settings/ApiKeysPanel", () => ({ ApiKeysPanel: () => null }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: { data: { timezone: "UTC", user: { user_id: "u1", email: "owner@example.com" } } }, ws: "w1", ents: { data: undefined }, projects: { data: [] } }),
}));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
import * as settings from "@/lib/api/settings";
import * as workspaces from "@/lib/api/workspaces";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const member = (over: object) => ({ id: "m", user_id: "u", name: "N", email: "n@x.test", role: "analyst", joined_at: "2026-01-01T00:00:00.000Z", last_active_at: null, ...over });
beforeEach(() => {
  vi.resetAllMocks();
  useToasts.setState({ toasts: [] });
  vi.mocked(workspaces.listMembers).mockResolvedValue(ok([member({ id: "m1", user_id: "u1", name: "Olive Owner", role: "owner" }), member({ id: "m2", user_id: "u2", name: "Ada Admin", role: "analyst" })]) as never);
  vi.mocked(settings.listInvitations).mockResolvedValue(ok([]) as never);
});
afterEach(cleanup);

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TeamSettings />
    </QueryClientProvider>,
  );

describe("STORY-096 scenario 4 / FR-SET-02: a role change states its window on the screen", () => {
  it("scenario 4: the members section states the two-part window (at once for new requests, within a minute for an open app), before anything is changed", async () => {
    mount();
    await screen.findByRole("combobox", { name: /role for ada admin/i });
    const t = screen.getByText(/role change/i).textContent!;
    expect(t).toMatch(/at once to new requests/i);
    expect(t).toMatch(/within a minute/i);
    expect(t).not.toMatch(/30 seconds/i);
  });

  it("scenario 4: changing a role sends it and the confirmation repeats the same window", async () => {
    vi.mocked(settings.changeRole).mockResolvedValue(ok({}) as never);
    mount();
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: /role for ada admin/i }), "viewer");
    expect(settings.changeRole).toHaveBeenCalledWith("m2", "viewer");
    await vi.waitFor(() => expect(useToasts.getState().toasts[0]?.body).toMatch(/within a minute/i));
    const body = useToasts.getState().toasts[0]!.body!;
    expect(body).not.toMatch(/30 seconds|refresh|reload/i);
  });
});
