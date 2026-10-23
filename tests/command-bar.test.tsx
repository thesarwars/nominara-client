import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, Entitlements, RunEstimate } from "@/lib/api/contract";

// STORY-089 Command bar shell (page-inventory §3, FR-CMD-01..07). Each `it` names the story's test scenario row.
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const shell = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
vi.mock("@/lib/api/tracking", () => ({ estimateRun: vi.fn(), triggerDeepScan: vi.fn() }));
vi.mock("@/lib/api/tools", () => ({ parseCommand: vi.fn() }));

import { CommandBar } from "@/components/shell/CommandBar";
import { useToasts } from "@/components/feedback/toast";
import { COMMAND_PARSE_CREDITS } from "@/lib/credits/schedule";
import * as tracking from "@/lib/api/tracking";
import * as tools from "@/lib/api/tools";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data, wallet: null }) as ApiResult<T>;
const ents = { plan_key: "growth", entitlements: { "deep_scan.credits": { value: 500, live: true }, "projects.max": { value: 3, live: true } } } as unknown as Entitlements;
const est = { credits: 500, wallet: { available: 2000, after: 1500, shortfall: null, cycle_end: "2026-11-01" } } as unknown as RunEstimate;

beforeEach(() => {
  shell.mockReturnValue({ projects: { data: [{ id: "p1", slug: "hubspot-crm", name: "HubSpot CRM" }] }, zeroProjectTier: false, projectsMax: 3, ents: { data: ents } });
  vi.mocked(tracking.estimateRun).mockResolvedValue(ok(est));
  vi.mocked(tracking.triggerDeepScan).mockResolvedValue(ok({ run_id: "run-9" }) as never);
  try {
    localStorage.clear();
  } catch {
    /* jsdom */
  }
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  useToasts.setState({ toasts: [] } as never);
});

function bar() {
  const onOpenChange = vi.fn();
  render(<CommandBar open onOpenChange={onOpenChange} />);
  return { onOpenChange, input: screen.getByRole("textbox", { name: "Ask or command" }) };
}

describe("STORY-089 Bar AC2 · results grouped into actions, navigation and recent, keyboard-operable, with a new-tab modifier", () => {
  it("a query groups its results under Actions and Navigate", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "scan hubspot");
    expect(screen.getByText("Actions")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "hubspot overview");
    expect(screen.getByText("Navigate")).toBeInTheDocument();
  });

  it("with no query, the recent commands are listed under Recent", () => {
    localStorage.setItem("nominara.cmd.recent", JSON.stringify([{ id: "nav-home", group: "Navigate", label: "Command Center", href: "/" }]));
    bar();
    expect(screen.getByText("Recent")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Command Center" })).toBeInTheDocument();
  });

  it("arrow keys move the selection and Enter navigates; Option/Alt+Enter opens a new tab instead", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { input } = bar();
    await user.type(input, "settings");
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Alt>}{Enter}{/Alt}");
    expect(open).toHaveBeenCalledWith("/settings/billing", "_blank");
    expect(push).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/settings/billing");
  });

  it("ArrowDown moves aria-selected to the next option", async () => {
    const user = userEvent.setup();
    shell.mockReturnValue({ projects: { data: [{ id: "p1", slug: "hubspot-crm", name: "HubSpot CRM" }, { id: "p2", slug: "hubspot-sales", name: "HubSpot Sales" }] }, zeroProjectTier: false, projectsMax: 3, ents: { data: ents } });
    const { input } = bar();
    await user.type(input, "hubspot");
    const before = screen.getAllByRole("option");
    expect(before.length).toBeGreaterThan(1);
    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
  });
});

describe("STORY-089 scenario 15 · Bar AC3: pressing accept twice reaches the confirmation, never the mutation", () => {
  it("Enter, Enter on a mutating action shows the exact effect and cost and does not start the scan", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "scan hubspot");
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/Confirm: Run deep scan now — HubSpot CRM/)).toBeInTheDocument();
    // Let the confirm step settle exactly as a person would see it (any deferred focus included), then press accept again.
    await new Promise((r) => setTimeout(r, 20));
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(tracking.triggerDeepScan).not.toHaveBeenCalled();
    expect(screen.getByText(/Confirm: Run deep scan now — HubSpot CRM/)).toBeInTheDocument();
    expect(screen.getByText("500 credits — flat")).toBeInTheDocument();
  });
});

describe("STORY-089 scenario 17 · Bar AC5: a long-running command enqueues, closes the bar at once, and links its status", () => {
  it("the bar closes before the trigger resolves, and the toast links the run", async () => {
    const user = userEvent.setup();
    let release: (v: unknown) => void = () => undefined;
    vi.mocked(tracking.triggerDeepScan).mockReturnValue(new Promise((r) => (release = r)) as never);
    const { input, onOpenChange } = bar();
    await user.type(input, "scan hubspot");
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("button", { name: /Confirm — 500 credits/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(tracking.triggerDeepScan).toHaveBeenCalledWith("p1", 500);
    release(ok({ run_id: "run-9" }));
    await waitFor(() => expect(useToasts.getState().toasts.length).toBe(1));
    expect(useToasts.getState().toasts[0]).toMatchObject({ href: "/p/hubspot-crm/overview?run=run-9" });
  });
});

describe("STORY-089 scenario 16 · Bar AC4: the bar labels how the input resolved and what it cost", () => {
  it("a command parse costs nothing (2026-10-08 lead decision): the shared constant is 0", () => {
    expect(COMMAND_PARSE_CREDITS).toBe(0);
  });

  it("local resolution is labelled local and free", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "hubspot overview");
    expect(screen.getByText("local · free")).toBeInTheDocument();
  });

  it("unresolved input offers the server parse at its real price (free), never a hardcoded credit", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "zzqx");
    const ask = screen.getByRole("button", { name: /Ask Nominara/ });
    expect(ask.textContent).toContain("free");
    expect(ask.textContent).not.toMatch(/\d+\s*credit/);
  });

  it("a server resolution is labelled server and its cost; a cache hit is labelled cached", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "zzqx");
    vi.mocked(tools.parseCommand).mockResolvedValueOnce(ok({ cached: false, cost: { credits: 0 } }) as never);
    await user.click(screen.getByRole("button", { name: /Ask Nominara/ }));
    await waitFor(() => expect(screen.getByText("server · free")).toBeInTheDocument());
    vi.mocked(tools.parseCommand).mockResolvedValueOnce(ok({ cached: true, cost: { credits: 0 } }) as never);
    await user.click(screen.getByRole("button", { name: /Ask Nominara/ }));
    await waitFor(() => expect(screen.getByText("cached · free")).toBeInTheDocument());
  });

  it("a failed server parse says it did not resolve and charged nothing, never a made-up price", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "zzqx");
    vi.mocked(tools.parseCommand).mockResolvedValueOnce({ ok: false, status: 503, error: { code: "degraded", message: "down", request_id: "" }, wallet: null } as never);
    await user.click(screen.getByRole("button", { name: /Ask Nominara/ }));
    const status = await screen.findByText(/^server · /);
    expect(status.textContent).toBe("server · not resolved");
    expect(within(document.body).queryByText(/◈/)).toBeNull();
  });
});
