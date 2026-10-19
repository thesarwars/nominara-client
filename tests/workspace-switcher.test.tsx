import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/feedback/Toaster";
import { useToasts } from "@/components/feedback/toast";
import { UserMenu, WorkspaceSwitcher } from "@/components/shell/Sidebar";

/**
 * STORY-125 scenarios 1, 2 and 4: the switcher lists the served GET /v1/workspaces, copes with exactly
 * one, and a REFUSED switch is visible to the user (role=alert) with the active workspace unchanged.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(),
  listWorkspaces: vi.fn(),
  getEntitlements: vi.fn(async () => ({ ok: true, status: 200, data: { entitlements: [] }, wallet: null })),
  getWallet: vi.fn(async () => ({ ok: true, status: 200, data: null, wallet: null })),
  getAccessGrants: vi.fn(async () => ({ ok: true, status: 200, data: [], wallet: null })),
}));
vi.mock("@/lib/api/projects", () => ({ listProjects: vi.fn(async () => ({ ok: true, status: 200, data: [], wallet: null })) }));
import * as session from "@/lib/api/session";

const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
const ws = (id: string, name: string, relationship = "owner") => ({ workspace_id: id, name, plan_key: "growth", relationship, role: "owner" });
const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {ui}
    <Toaster />
  </QueryClientProvider>
);
const open = async () => {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /Acme/ }));
  return user;
};

beforeEach(() => {
  vi.mocked(session.getMe).mockResolvedValue(ok({ active_workspace_id: "w1", user: { name: "A", email: "a@x.test" } }) as never);
  useToasts.setState({ toasts: [] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("STORY-125: the workspace switcher", () => {
  it("STORY-125 #1: lists the workspaces the API served, with the active one marked", async () => {
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([ws("w1", "Acme"), ws("w2", "Globex Agency", "client")]) as never);
    render(wrap(<WorkspaceSwitcher rail={false} />));
    await open();
    expect(await screen.findByRole("menuitem", { name: /Globex Agency/ })).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.queryByText(/ws-loadtest|Fixture/i)).toBeNull();
  });
  it("STORY-125 #2: a caller with exactly one workspace sees it, with no empty state", async () => {
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([ws("w1", "Acme")]) as never);
    render(wrap(<WorkspaceSwitcher rail={false} />));
    await open();
    expect(await screen.findAllByRole("menuitem")).toHaveLength(1);
    expect(screen.queryByText(/no workspaces|something went wrong/i)).toBeNull();
  });
  it("STORY-125 #4: a refused switch says so in a role=alert region, and nothing is claimed as switched", async () => {
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([ws("w1", "Acme"), ws("w2", "Globex Agency")]) as never);
    const f = vi.fn(async () => new Response("{}", { status: 403 }));
    vi.stubGlobal("fetch", f);
    render(wrap(<WorkspaceSwitcher rail={false} />));
    const user = await open();
    await user.click(await screen.findByRole("menuitem", { name: /Globex Agency/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn.t switch/i);
    expect(alert).toHaveTextContent(/Globex Agency/);
    expect(f).toHaveBeenCalledWith("/api/auth/switch/w2", { method: "POST" });
    await waitFor(() => expect(screen.getByRole("button", { name: /Acme/ })).toBeInTheDocument());
  });
  it("STORY-125 #3: a successful switch shows no alert", async () => {
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([ws("w1", "Acme"), ws("w2", "Globex Agency")]) as never);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    render(wrap(<WorkspaceSwitcher rail={false} />));
    const user = await open();
    await user.click(await screen.findByRole("menuitem", { name: /Globex Agency/ }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("STORY-125 #4: an unreachable server is not blamed on the workspace: neutral copy, no 'refused'", async () => {
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([ws("w1", "Acme"), ws("w2", "Globex Agency")]) as never);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("network"))));
    render(wrap(<WorkspaceSwitcher rail={false} />));
    const user = await open();
    await user.click(await screen.findByRole("menuitem", { name: /Globex Agency/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn.t switch to Globex Agency/i);
    expect(alert).not.toHaveTextContent(/refused/i);
  });
  it("STORY-125 #6: a sign-out the server did not confirm says so in a role=alert region and does not claim to have signed out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(wrap(<UserMenu rail={false} name="Ada Lovelace" email="ada@x.test" />));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Ada Lovelace/ }));
    await user.click(await screen.findByRole("menuitem", { name: /sign out/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn.t sign out/i);
    expect(alert).toHaveTextContent(/still signed in/i);
  });
});
