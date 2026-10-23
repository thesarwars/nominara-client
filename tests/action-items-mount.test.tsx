import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ActionItemsPage from "@/app/(dashboard)/action-items/page";
import { CommandCenter } from "@/components/command-center/CommandCenter";
import type { ActionItem } from "@/lib/api/contract";

/**
 * STORY-147 AC5, asserted AT THE MOUNT SITES (the /action-items page and the Command Center), not on a
 * prop default: the facts are what the page asks the server for, and that on the zero-project tier it
 * never asks at all — a fact with no timer in it. `getActionItems` is a passthrough spy.
 */
const shell = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const getActionItems = vi.fn();
const getWorkspaceSummary = vi.fn();
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: (...a: unknown[]) => getWorkspaceSummary(...a), getActionItems: (...a: unknown[]) => getActionItems(...a) }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [{ workspace_id: "ws-1", role: "owner" }] }), useWalletSink: () => vi.fn() }));

const row = (id: string, title: string): ActionItem => ({
  id, short_ref: `HUB-${id}`, project_id: "22222222-2222-4222-8222-222222222222", project_name: "HubSpot CRM", project_slug: "hubspot-crm", code: "AUX-R-014", title, severity: "high", source: "aux",
  kind: "technical", impact: 74, effort: "s", primary_action: { kind: "open_task", target: id }, created_at: "2026-10-01T00:00:00Z",
  project_count: 1, projects: [{ id: "22222222-2222-4222-8222-222222222222", name: "HubSpot CRM", slug: "hubspot-crm" }],
});
const served = (items: ActionItem[]) => ({ ok: true as const, status: 200, data: { items, next: null }, wallet: null });
const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;
const state = (zeroProjectTier: boolean) => ({ me: { data: { persona: null, timezone: "UTC" } }, ws: "ws-1", ents: { data: undefined }, wallet: { data: undefined }, zeroProjectTier, tier: zeroProjectTier ? "zero" : "normal", projectsMax: zeroProjectTier ? 0 : 3 });

beforeEach(() => {
  getActionItems.mockReset();
  getWorkspaceSummary.mockReset().mockResolvedValue({ ok: true, status: 200, data: { projects: [], health: {}, tasks: [] }, wallet: null });
});
afterEach(cleanup);

describe("STORY-147 AC5: /action-items mount site", () => {
  it("STORY-147 AC5: the page asks the server for the active workspace's first page, and counts what it returns in server order", async () => {
    shell.mockReturnValue(state(false));
    let release!: (v: unknown) => void;
    getActionItems.mockReturnValue(new Promise((r) => (release = r)));
    render(wrap(<ActionItemsPage />));
    const heading = () => screen.getByRole("heading", { name: /Cross-project action items/ });
    expect(heading()).toHaveTextContent("(—)"); // AC2: no count while nothing has been served
    await act(async () => release(served([row("b", "second-by-impact"), row("a", "first-by-id")])));
    await waitFor(() => expect(heading()).toHaveTextContent("(2)"));
    expect(getActionItems).toHaveBeenCalledWith("ws-1", undefined);
    expect(screen.getAllByRole("listitem").map((li) => /second-by-impact|first-by-id/.exec(li.textContent ?? "")![0])).toEqual(["second-by-impact", "first-by-id"]);
  });
  it("STORY-147 AC5: a served empty list says nothing to act on, with a count of 0 only because it was served", async () => {
    shell.mockReturnValue(state(false));
    getActionItems.mockResolvedValue(served([]));
    render(wrap(<ActionItemsPage />));
    expect(await screen.findByText("Nothing to act on")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Cross-project action items/ })).toHaveTextContent("(0)");
  });
  it("STORY-147 AC5: a failed read is an error with Retry, not an all-clear and not (0)", async () => {
    shell.mockReturnValue(state(false));
    getActionItems.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "The service is unavailable", request_id: "" }, wallet: null });
    render(wrap(<ActionItemsPage />));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText("Nothing to act on")).toBeNull();
    expect(screen.getByRole("heading", { name: /Cross-project action items/ })).toHaveTextContent("(—)");
  });
});

describe("STORY-147 AC5: /action-items on the zero-project tier", () => {
  it("STORY-147 AC5: reached by URL on the zero-project tier (nav entry hidden, no projects), the page never asks, and says no projects rather than all-clear or (0)", async () => {
    shell.mockReturnValue(state(true));
    render(wrap(<ActionItemsPage />));
    await act(async () => {});
    expect(getActionItems).not.toHaveBeenCalled();
    // Nothing looked, so the body must not claim a clean bill of health, and no count appears at all.
    expect(screen.queryByText("Nothing to act on")).toBeNull();
    expect(screen.queryByRole("heading", { name: /\(0\)|\(—\)/ })).toBeNull();
    expect(screen.getByText("No projects yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Tools" })).toHaveAttribute("href", "/tools");
  });
});

describe("STORY-147 AC5: Command Center mount site", () => {
  it("STORY-147 AC5: the zero-project tier never asks for action items (and renders nothing)", async () => {
    shell.mockReturnValue(state(true));
    const { container } = render(wrap(<CommandCenter />));
    await act(async () => {});
    expect(getActionItems).not.toHaveBeenCalled();
    expect(getWorkspaceSummary).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });
  it("STORY-147 AC5: any other tier asks once for the workspace's first page and shows the top of the queue", async () => {
    shell.mockReturnValue(state(false));
    getActionItems.mockResolvedValue(served([row("a", "Add JSON-LD")]));
    render(wrap(<CommandCenter />));
    expect(await screen.findByText("Add JSON-LD")).toBeInTheDocument();
    expect(getActionItems).toHaveBeenCalledTimes(1);
    expect(getActionItems).toHaveBeenCalledWith("ws-1", undefined);
  });
});
