import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, Entitlements } from "@/lib/api/contract";

// STORY-089 Command bar shell (page-inventory §3, FR-CMD-01..07). Each `it` names the story's test scenario row.
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const shell = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
vi.mock("@/lib/api/tools", () => ({ parseCommand: vi.fn() }));
vi.mock("@/lib/api/command", () => ({ getCommandEntities: vi.fn(), executeCommand: vi.fn() }));

import { CommandBar } from "@/components/shell/CommandBar";
import { useToasts } from "@/components/feedback/toast";
import { COMMAND_PARSE_CREDITS } from "@/lib/credits/schedule";
import * as command from "@/lib/api/command";
import * as tools from "@/lib/api/tools";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data, wallet: null }) as ApiResult<T>;
const ents = { plan_key: "growth", entitlements: { "deep_scan.credits": { value: 500, live: true }, "projects.max": { value: 3, live: true } } } as unknown as Entitlements;
const P1 = "11111111-1111-4111-8111-111111111111";
const PARSE_ID = "22222222-2222-4222-8222-222222222222";
const none = { project: false, competitor: false, prompt: false, tool_run: false };
/** What POST /v1/command/parse answers for one resolved intent (the served shape). */
const parsed = (intent: string, over: Record<string, unknown> = {}, action: Record<string, unknown> = {}) =>
  ({
    parse_id: PARSE_ID,
    resolved_by: "grammar",
    intent,
    confidence: 0.95,
    slots: {},
    candidates: [],
    suggestions: [],
    cost: { credits: 0 },
    cached: false,
    entities: [{ slot: "project", kind: "project", id: P1, name: "HubSpot CRM" }],
    actions: [{ action_id: intent, kind: intent, label: "x", is_mutating: true, requires_confirmation: true, required_permission: "tracking:trigger", handling: "execute", disabled_reason: null, credit_estimate: { credits: 500 }, ...action }],
    ...over,
  }) as never;
const executedRun = ok({ outcome: "executed", intent: "run_deep_scan", resource: { type: "run", id: "run-9" }, target: null, credits_charged: 500 }) as never;

/** The shell the bar reads: the signed-in user and the active workspace key what it remembers. */
const shellFor = (ws: string, user: string, projects = [{ id: P1, slug: "hubspot-crm", name: "HubSpot CRM" }]) => ({ me: { data: { user: { user_id: user } } }, ws, projects: { data: projects }, zeroProjectTier: false, projectsMax: 3, ents: { data: ents } });

beforeEach(() => {
  shell.mockReturnValue(shellFor("ws1", "u1"));
  vi.mocked(command.getCommandEntities).mockResolvedValue(ok({ entities: [], limit_per_kind: 200, truncated: none }) as never);
  vi.mocked(tools.parseCommand).mockImplementation(async (text: string) => ok(parsed(text.includes("task") ? "create_task" : "run_deep_scan", text.includes("task") ? { entities: [] } : {}, text.includes("task") ? { required_permission: "task:create", credit_estimate: null } : {})));
  vi.mocked(command.executeCommand).mockResolvedValue(executedRun);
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
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CommandBar open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return { onOpenChange, input: screen.getByRole("textbox", { name: "Ask or command" }) };
}

describe("STORY-089 Bar AC2 · results grouped into actions, navigation and recent, keyboard-operable, with a new-tab modifier", () => {
  it("a query groups its results under Actions and Navigate", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "run deep scan on hubspot");
    expect(screen.getByText("Actions")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "hubspot overview");
    expect(screen.getByText("Navigate")).toBeInTheDocument();
  });

  it("with no query, the recent commands are listed under Recent", () => {
    localStorage.setItem("nominara.cmd.recent:u1:ws1", JSON.stringify([{ id: "nav-home", group: "Navigate", label: "Command Center", href: "/" }]));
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
    shell.mockReturnValue({ ws: "ws1", projects: { data: [{ id: P1, slug: "hubspot-crm", name: "HubSpot CRM" }, { id: "p2", slug: "hubspot-sales", name: "HubSpot Sales" }] }, zeroProjectTier: false, projectsMax: 3, ents: { data: ents } });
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
    await user.type(input, "run deep scan on hubspot");
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/Confirm: Run deep scan now — HubSpot CRM/)).toBeInTheDocument();
    // Let the confirm step settle exactly as a person would see it (any deferred focus included), then press accept again.
    await new Promise((r) => setTimeout(r, 20));
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(command.executeCommand).not.toHaveBeenCalled();
    expect(screen.getByText(/Confirm: Run deep scan now — HubSpot CRM/)).toBeInTheDocument();
    expect(screen.getByText("500 credits — flat")).toBeInTheDocument();
  });
});

describe("STORY-089 scenario 17 · Bar AC5: a long-running command enqueues, closes the bar at once, and links its status", () => {
  it("the bar closes before the trigger resolves, and the toast links the run", async () => {
    const user = userEvent.setup();
    let release: (v: unknown) => void = () => undefined;
    vi.mocked(command.executeCommand).mockReturnValue(new Promise((r) => (release = r)) as never);
    const { input, onOpenChange } = bar();
    await user.type(input, "run deep scan on hubspot");
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("button", { name: /Confirm — 500 credits/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(command.executeCommand).toHaveBeenCalledWith({ parse_id: PARSE_ID, action_id: "run_deep_scan", project_id: P1 }, 500);
    release(executedRun);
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
    vi.mocked(tools.parseCommand).mockResolvedValueOnce(ok(parsed("unresolved", { cached: false, actions: [], entities: [] })) as never);
    await user.click(screen.getByRole("button", { name: /Ask Nominara/ }));
    await waitFor(() => expect(screen.getByText("server · free")).toBeInTheDocument());
    vi.mocked(tools.parseCommand).mockResolvedValueOnce(ok(parsed("unresolved", { cached: true, actions: [], entities: [] })) as never);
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

async function choose(query: string) {
  const user = userEvent.setup();
  const view = bar();
  await user.type(view.input, query);
  await user.keyboard("{Enter}");
  return { user, ...view };
}

describe("STORY-085 scenario 2/6 · local resolution sends nothing and is labelled", () => {
  it("STORY-085 scenario 2: typing a command the grammar knows sends no request at all, however long it is", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "run deep scan on hubspot");
    expect(tools.parseCommand).not.toHaveBeenCalled();
    expect(command.executeCommand).not.toHaveBeenCalled();
    expect(screen.getByText("local · free")).toBeInTheDocument();
  });

  it("STORY-085 scenario 6: the control states its own price before anything is chosen: a priced action shows credits, a free one says free", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "run deep scan on hubspot");
    expect(within(screen.getByRole("option", { name: /Run deep scan now/ })).getByText("500 credits")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "create a task to fix the schema");
    expect(within(screen.getByRole("option", { name: /Create task/ })).getByText("free")).toBeInTheDocument();
  });
});

describe("STORY-085 AC execute · deep scan and create task execute from the bar (decision 78c)", () => {
  it("STORY-085 AC14: a deep scan parses (free), shows the exact figure from the parse, and executes with the parse id and that figure", async () => {
    const { user } = await choose("run deep scan on hubspot");
    expect(tools.parseCommand).toHaveBeenCalledWith("run deep scan on HubSpot CRM");
    expect(await screen.findByText("500 credits — flat")).toBeInTheDocument();
    expect(command.executeCommand).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /Confirm — 500 credits/ }));
    expect(command.executeCommand).toHaveBeenCalledWith({ parse_id: PARSE_ID, action_id: "run_deep_scan", project_id: P1 }, 500);
  });

  it("STORY-085 AC14: create a task executes through the same endpoint, states free, and sends no confirmed figure", async () => {
    vi.mocked(command.executeCommand).mockResolvedValue(ok({ outcome: "executed", intent: "create_task", resource: { type: "task", id: "t1" }, target: null, credits_charged: 0 }) as never);
    const { user } = await choose("create a task to fix the schema");
    expect(tools.parseCommand).toHaveBeenCalledWith("create a task to fix the schema");
    expect(await screen.findByText(/Confirm: Create task/)).toBeInTheDocument();
    expect(screen.getByText("free")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Confirm — free/ }));
    expect(command.executeCommand).toHaveBeenCalledWith({ parse_id: PARSE_ID, action_id: "create_task", project_id: P1 }, null);
    await waitFor(() => expect(useToasts.getState().toasts[0]).toMatchObject({ title: expect.stringMatching(/Task created/) }));
  });

  it("STORY-085 scenario 16: a changed figure re-presents the confirmation with the new price, and the second confirm echoes it", async () => {
    vi.mocked(command.executeCommand).mockResolvedValueOnce({ ok: false, status: 409, error: { code: "price_changed", message: "The price changed.", details: { shown: 500, recomputed: 650 }, request_id: "" }, wallet: null } as never);
    const { user } = await choose("run deep scan on hubspot");
    await user.click(await screen.findByRole("button", { name: /Confirm — 500 credits/ }));
    expect(await screen.findByText("650 credits — flat")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/price changed/i);
    expect(useToasts.getState().toasts).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: /Confirm — 650 credits/ }));
    expect(command.executeCommand).toHaveBeenLastCalledWith({ parse_id: PARSE_ID, action_id: "run_deep_scan", project_id: P1 }, 650);
  });

  it("STORY-085 scenario 14/15: a used or expired parse id (409) says to ask again; the bar never retries by itself", async () => {
    vi.mocked(command.executeCommand).mockResolvedValueOnce({ ok: false, status: 409, error: { code: "conflict", message: "this parse id is unknown, expired or already used; parse again", request_id: "" }, wallet: null } as never);
    const { user } = await choose("run deep scan on hubspot");
    await user.click(await screen.findByRole("button", { name: /Confirm — 500 credits/ }));
    await waitFor(() => expect(useToasts.getState().toasts[0]).toMatchObject({ tone: "critical" }));
    expect(command.executeCommand).toHaveBeenCalledTimes(1);
  });
});

describe("STORY-085 scenario 17/18 · a forbidden or out-of-plan action is disabled with its reason, never hidden", () => {
  it("STORY-085 scenario 17: a role that cannot run the action sees it disabled, naming the permission; nothing is executed", async () => {
    vi.mocked(tools.parseCommand).mockResolvedValue(ok(parsed("run_deep_scan", {}, { disabled_reason: "forbidden:tracking:trigger" })) as never);
    await choose("run deep scan on hubspot");
    const option = await screen.findByRole("option", { name: /Run deep scan now/ });
    await waitFor(() => expect(option).toHaveAttribute("aria-disabled", "true"));
    expect(screen.getByRole("status")).toHaveTextContent(/tracking:trigger/);
    expect(screen.queryByText(/Confirm:/)).toBeNull();
    expect(command.executeCommand).not.toHaveBeenCalled();
  });

  it("STORY-085 scenario 18: an action outside the plan names the plan that unlocks it", async () => {
    vi.mocked(tools.parseCommand).mockResolvedValue(ok(parsed("build_report", {}, { handling: "open_screen", required_permission: "export:data", disabled_reason: "feature_not_in_plan:exports.pdf_per_cycle", credit_estimate: null })) as never);
    await choose("build a report for hubspot");
    expect(await screen.findByRole("status")).toHaveTextContent(/Growth plan/);
    expect(command.executeCommand).not.toHaveBeenCalled();
  });
});

describe("STORY-085 · every other mutating intent opens the right screen, prefilled (decision 78c)", () => {
  const opened = (screen_: string, prefill: Record<string, string>, intent: string) => ok({ outcome: "open_screen", intent, resource: null, target: { screen: screen_, prefill }, credits_charged: 0 }) as never;

  it("STORY-085: a tool run executes the parse (free, nothing charged) and opens the tool screen with the project", async () => {
    vi.mocked(tools.parseCommand).mockResolvedValue(ok(parsed("run_visibility_scan", {}, { handling: "open_screen", required_permission: "lookup:execute", credit_estimate: null })) as never);
    vi.mocked(command.executeCommand).mockResolvedValue(opened("tools.visibility_scan", { project_name: "HubSpot CRM", project_id: P1 }, "run_visibility_scan"));
    await choose("run a visibility scan on hubspot");
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/tools/visibility-scan?project_name=HubSpot+CRM&project_id=${P1}`));
    expect(command.executeCommand).toHaveBeenCalledWith({ parse_id: PARSE_ID, action_id: "run_visibility_scan", project_id: P1 }, null);
  });

  it("STORY-085: create a project opens the onboarding step with the typed name; invite opens Team with the email and role", async () => {
    vi.mocked(tools.parseCommand).mockResolvedValue(ok(parsed("create_project", { entities: [] }, { handling: "open_screen", required_permission: "project:create", credit_estimate: null })) as never);
    vi.mocked(command.executeCommand).mockResolvedValue(opened("projects.new", { name: "Wayne Analytics" }, "create_project"));
    const first = await choose("create a project called Wayne Analytics");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/project?name=Wayne+Analytics"));
    cleanup();
    push.mockClear();
    vi.mocked(tools.parseCommand).mockResolvedValue(ok(parsed("invite_member", { entities: [] }, { handling: "open_screen", required_permission: "member:invite", credit_estimate: null })) as never);
    vi.mocked(command.executeCommand).mockResolvedValue(opened("members.invite", { email: "jo@example.com", role: "viewer" }, "invite_member"));
    await choose("invite jo@example.com as viewer");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings/team?email=jo%40example.com&role=viewer"));
    void first;
  });

  it("STORY-085: build a report opens that project's Reports section", async () => {
    vi.mocked(tools.parseCommand).mockResolvedValue(ok(parsed("build_report", {}, { handling: "open_screen", required_permission: "export:data", credit_estimate: null })) as never);
    vi.mocked(command.executeCommand).mockResolvedValue(opened("reports.new", { project_name: "HubSpot CRM", project_id: P1 }, "build_report"));
    await choose("build a report for hubspot");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/p/hubspot-crm/reports"));
  });
});

describe("STORY-085 scenario 1 · first keystroke to first render", () => {
  it("STORY-085 scenario 1 (FR-NL-01): a keystroke renders its results within 60 ms, on a full-size index", async () => {
    const kinds = ["project", "competitor", "prompt", "tool_run"] as const;
    const entities = kinds.flatMap((kind, k) => Array.from({ length: 200 }, (_, i) => ({ kind, id: `30000000-0000-4000-8000-${String(k * 1000 + i).padStart(12, "0")}`, name: `${kind} entry ${i} hubspot`, project_id: null })));
    vi.mocked(command.getCommandEntities).mockResolvedValue(ok({ entities, limit_per_kind: 200, truncated: none }) as never);
    const { input } = bar();
    await waitFor(() => expect(command.getCommandEntities).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    const t0 = performance.now();
    fireEvent.change(input, { target: { value: "h" } });
    const t1 = performance.now();
    expect(screen.getByRole("listbox", { name: "Results" })).toBeInTheDocument();
    expect(t1 - t0).toBeLessThanOrEqual(60);
  });
});

describe("STORY-085 scenario 8/12 · no open-ended agent: nothing matched is unresolved with suggestions", () => {
  it("STORY-085 scenario 8: input matching no intent offers example commands, never an action", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "tell me about the weather in berlin");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText(/Not resolved locally/)).toBeInTheDocument();
    expect(screen.getByText(/Try:/)).toBeInTheDocument();
  });

  it("STORY-085 scenario 12: an ambiguous server parse lists its candidates for the person to pick, and picks none for them", async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "zzqx");
    vi.mocked(tools.parseCommand).mockResolvedValueOnce(ok({ ...(parsed("unresolved") as object), intent: "unresolved", resolved_by: null, actions: [], entities: [], candidates: [{ intent: "create_project", confidence: 0.5, slots: {} }, { intent: "create_task", confidence: 0.5, slots: {} }] }) as never);
    await user.click(screen.getByRole("button", { name: /Ask Nominara/ }));
    expect(await screen.findByText(/Did you mean/)).toBeInTheDocument();
    expect(screen.getByText("Create a project")).toBeInTheDocument();
    expect(screen.getByText("Create a task")).toBeInTheDocument();
    expect(command.executeCommand).not.toHaveBeenCalled();
  });
});

describe("STORY-085 · what the bar remembers belongs to one user in one workspace", () => {
  const remembered = async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "settings");
    await user.keyboard("{Enter}");
    cleanup();
    return input;
  };

  it("a recent action chosen in one workspace is listed there and not in another", async () => {
    await remembered();
    bar();
    expect(screen.getByText("Recent")).toBeInTheDocument();
    cleanup();
    shell.mockReturnValue(shellFor("ws2", "u1"));
    bar();
    expect(screen.queryByText("Recent")).toBeNull();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("another user on the same browser sees none of it", async () => {
    await remembered();
    shell.mockReturnValue(shellFor("ws1", "u2"));
    bar();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("a remembered action on a project the workspace no longer lists is not shown", () => {
    localStorage.setItem(
      "nominara.cmd.recent:u1:ws1",
      JSON.stringify([
        { id: "deep-gone", group: "Actions", intent: "run_deep_scan", label: "Run deep scan now — Gone Co", mutating: { kind: "run_deep_scan", projectId: "99999999-9999-4999-8999-999999999999", projectName: "Gone Co", projectSlug: "gone", credits: 500, query: "run deep scan on Gone Co" } },
        { id: "nav-home", group: "Navigate", label: "Command Center", href: "/" },
      ]),
    );
    bar();
    expect(screen.queryByText(/Gone Co/)).toBeNull();
    expect(screen.getByRole("option", { name: "Command Center" })).toBeInTheDocument();
  });

  it("the old single, unkeyed list is never read", () => {
    localStorage.setItem("nominara.cmd.recent", JSON.stringify([{ id: "nav-home", group: "Navigate", label: "Command Center", href: "/" }]));
    bar();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });
});

describe("STORY-085 · create task offers the first four projects and says so", () => {
  it("with more than four projects, the rest are named as not listed and point at the Action Plan, never silently dropped", async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ id: `1000000${i}-1111-4111-8111-111111111111`, slug: `p${i}`, name: `Project ${i}` }));
    shell.mockReturnValue(shellFor("ws1", "u1", six));
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "create a task to fix schema");
    expect(screen.getAllByRole("option", { name: /^Create task — Project/ })).toHaveLength(4);
    const more = screen.getByRole("option", { name: /2 more projects/ });
    expect(more).toHaveAttribute("aria-disabled", "true");
    expect(more.textContent).toMatch(/Action Plan/);
  });
});

describe("STORY-085 · a screen is sent only the prefill it reads", () => {
  it("the competitor finder takes a site, so only the project id travels, not the name", async () => {
    vi.mocked(tools.parseCommand).mockResolvedValue(ok(parsed("run_competitor_finder", {}, { handling: "open_screen", required_permission: "lookup:execute", credit_estimate: null })) as never);
    vi.mocked(command.executeCommand).mockResolvedValue(ok({ outcome: "open_screen", intent: "run_competitor_finder", resource: null, target: { screen: "tools.competitor_finder", prefill: { project_name: "HubSpot CRM", project_id: P1 } }, credits_charged: 0 }) as never);
    await choose("find competitors for hubspot");
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/tools/competitor-finder?project_id=${P1}`));
  });
});

describe("STORY-089 scenario 22 · Modal AC: a wallet that cannot cover the price turns the confirmation into a purchase step in place", () => {
  const short = (details: Record<string, unknown>) => ({ ok: false, status: 402, error: { code: "insufficient_credits", message: "Not enough credits", request_id: "", details }, wallet: null }) as never;
  const reach = async () => {
    const user = userEvent.setup();
    const { input } = bar();
    await user.type(input, "run deep scan on hubspot");
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("button", { name: /Confirm — 500 credits/ }));
    return user;
  };

  it("402 re-presents the bar with the shortfall, the packs and the tracking-continues reminder; no generic toast", async () => {
    vi.mocked(command.executeCommand).mockResolvedValueOnce(short({ required: 500, available: 120, packs: [{ key: "starter_vault", credits: 1000, price_usd: "15" }] }));
    await reach();
    expect(await screen.findByText(/short by/i)).toBeInTheDocument();
    expect(screen.getByText(/scheduled tracking is unaffected/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /buy/i })).toHaveAttribute("href", "/settings/billing?pack=starter_vault");
    expect(useToasts.getState().toasts).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /Confirm —/ })).toBeNull();
  });

  it("Enter on the Buy link is not swallowed by the confirm step's accept guard", async () => {
    vi.mocked(command.executeCommand).mockResolvedValueOnce(short({ required: 500, available: 120, packs: [{ key: "starter_vault", credits: 1000, price_usd: "15" }] }));
    await reach();
    const buy = await screen.findByRole("link", { name: /buy/i });
    const notPrevented = fireEvent.keyDown(buy, { key: "Enter" });
    expect(notPrevented).toBe(true);
  });

  const pack = { key: "starter_vault", credits: 1000, price_usd: "15" };
  const malformed: [string, Record<string, unknown>][] = [
    ["required missing", { available: 120, packs: [pack] }],
    ["available missing", { required: 500, packs: [pack] }],
    ["required empty string", { required: "", available: 120, packs: [pack] }],
    ["available empty string", { required: 500, available: "", packs: [pack] }],
    ["required not above available", { required: 120, available: 120, packs: [pack] }],
    ["available above required", { required: 100, available: 120, packs: [pack] }],
    ["no packs", { required: 500, available: 120, packs: [] }],
    ["packs not an array", { required: 500, available: 120, packs: "x" }],
    ["pack key not a string", { required: 500, available: 120, packs: [{ ...pack, key: 7 }] }],
    ["pack credits not finite", { required: 500, available: 120, packs: [{ ...pack, credits: "1000" }] }],
    ["pack credits NaN", { required: 500, available: 120, packs: [{ ...pack, credits: Number.NaN }] }],
    ["pack price not a string", { required: 500, available: 120, packs: [{ ...pack, price_usd: 15 }] }],
  ];
  for (const [name, details] of malformed) {
    it(`a 402 with ${name} does not invent a purchase step: it says nothing was run`, async () => {
      vi.mocked(command.executeCommand).mockResolvedValueOnce(short(details));
      await reach();
      await waitFor(() => expect(useToasts.getState().toasts[0]).toMatchObject({ title: "Nothing was run" }));
      expect(screen.queryByText(/short by/i)).toBeNull();
    });
  }

  it("a malformed pack is dropped and a valid one kept", async () => {
    vi.mocked(command.executeCommand).mockResolvedValueOnce(short({ required: 500, available: 120, packs: [{ ...pack, key: 7 }, pack] }));
    await reach();
    expect(await screen.findAllByRole("link", { name: /buy/i })).toHaveLength(1);
  });

  it("the purchase step takes focus and is announced: the operator never has to hunt for why nothing ran", async () => {
    vi.mocked(command.executeCommand).mockResolvedValueOnce(short({ required: 500, available: 120, packs: [pack] }));
    await reach();
    await screen.findByText(/short by/i);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Run deep scan now/);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("shortfall-panel")));
  });
});
