import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ActionItemsPage from "@/app/(dashboard)/action-items/page";
import { CommandCenter } from "@/components/command-center/CommandCenter";
import { Sidebar } from "@/components/shell/Sidebar";

/**
 * STORY-147 AC5, at the level where production decides: the REAL useShell, on a cold load, with entitlements and the project
 * list still in flight. While the tier is unknown nothing may ask for action items (the answer could be "Nothing to act on" for
 * a workspace that was never going to be asked), and once it resolves to the zero-project tier it still must not.
 * Only the network edge is faked; getActionItems is a passthrough spy.
 */
const getMe = vi.fn();
const getEntitlements = vi.fn();
const listProjects = vi.fn();
const getActionItems = vi.fn();
vi.mock("@/lib/api/session", () => ({
  getMe: () => getMe(),
  getEntitlements: () => getEntitlements(),
  getWallet: vi.fn(async () => ({ ok: true, status: 200, data: { available: 0, reserved: 0 }, wallet: null })),
  listWorkspaces: vi.fn(async () => ({ ok: true, status: 200, data: [{ workspace_id: "ws-1", role: "owner" }], wallet: null })),
  getAccessGrants: vi.fn(async () => ({ ok: true, status: 200, data: [], wallet: null })),
}));
vi.mock("@/lib/api/projects", () => ({ listProjects: () => listProjects() }));
vi.mock("@/lib/api/workspaces", () => ({
  getWorkspaceSummary: vi.fn(async () => ({ ok: true, status: 200, data: { projects: [], health: {}, tasks: [] }, wallet: null })),
  getActionItems: (...a: unknown[]) => getActionItems(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
const ents = (max: number) => ok({ entitlements: { "projects.max": { value: max, live: true } } });
const fail = { ok: false as const, status: 503, error: { code: "degraded", message: "down", request_id: "" }, wallet: null };
const deferred = () => {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const mounts: [string, () => ReactElement][] = [
  ["/action-items page", () => <ActionItemsPage />],
  ["Command Center", () => <CommandCenter />],
  ["Sidebar", () => <Sidebar />],
];
const wrap = (ui: ReactElement) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

beforeEach(() => {
  for (const m of [getMe, getEntitlements, listProjects, getActionItems]) m.mockReset();
  getMe.mockResolvedValue(ok({ active_workspace_id: "ws-1", persona: null, timezone: "UTC", user: { name: "Ada", email: "ada@example.com" } }));
  getActionItems.mockResolvedValue(ok({ items: [], next: null }));
});
afterEach(cleanup);

describe.each(mounts)("STORY-147 AC5: %s, REAL useShell on a cold load", (_name, mount) => {
  it("STORY-147 AC5: no action-items request while entitlements and the project list are in flight, and none once the tier resolves to zero", async () => {
    const e = deferred();
    const p = deferred();
    getEntitlements.mockReturnValue(e.promise);
    listProjects.mockReturnValue(p.promise);
    render(wrap(mount()));
    await tick();
    expect(getActionItems).not.toHaveBeenCalled();
    expect(screen.queryByText("Nothing to act on")).toBeNull();
    await act(async () => e.resolve(ents(0)));
    await tick();
    expect(getActionItems).not.toHaveBeenCalled(); // plan allows none; the list is still unknown
    await act(async () => p.resolve(ok([])));
    await tick();
    expect(getActionItems).not.toHaveBeenCalled();
    expect(screen.queryByText("Nothing to act on")).toBeNull();
  });
  it("STORY-147 AC5 (control): a plan that allows projects asks once the tier is known, so the assertions above can fail", async () => {
    getEntitlements.mockResolvedValue(ents(3));
    listProjects.mockResolvedValue(ok([]));
    render(wrap(mount()));
    await waitFor(() => expect(getActionItems).toHaveBeenCalledTimes(1));
    expect(getActionItems).toHaveBeenCalledWith("ws-1", undefined);
  });
  it("STORY-147 AC5: a failed entitlements read is not the zero tier, so it asks", async () => {
    getEntitlements.mockResolvedValue(fail);
    listProjects.mockResolvedValue(ok([]));
    render(wrap(mount()));
    await waitFor(() => expect(getActionItems).toHaveBeenCalled());
  });
});

describe("STORY-147 AC5: the /action-items page while the tier is unknown", () => {
  it("STORY-147 AC5: shows its loading state (no all-clear, no count) until the tier resolves", async () => {
    const e = deferred();
    getEntitlements.mockReturnValue(e.promise);
    listProjects.mockResolvedValue(ok([]));
    render(wrap(<ActionItemsPage />));
    await tick();
    expect(screen.queryByText("Nothing to act on")).toBeNull();
    expect(screen.queryByText("No projects yet")).toBeNull();
    expect(screen.getByRole("heading", { name: /Cross-project action items/ })).toHaveTextContent("(—)");
    await act(async () => e.resolve(ents(0)));
    expect(await screen.findByText("No projects yet")).toBeInTheDocument();
  });
});
