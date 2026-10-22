import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TeamSettings } from "@/components/settings/TeamSettings";
import { CreditPacks } from "@/components/settings/CreditPacks";
import { BillingSettings } from "@/components/settings/BillingSettings";
import { PromptsSection } from "@/components/prompts/PromptsSection";
import { SchedulePanel } from "@/components/overview/SchedulePanel";
import { WorkspaceSettings } from "@/components/settings/WorkspaceSettings";
import type { ApiResult } from "@/lib/api/contract";

/**
 * STORY-019 (client half): controls are driven by PERMISSION_MATRIX plus the LIVE role from
 * GET /v1/workspaces and the project scope from the caller's row of GET /v1/workspaces/{id}/members.
 * These render the real components over the REAL useCan; only the endpoints are stubbed.
 */
vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/session", () => ({ listWorkspaces: vi.fn(), getWallet: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ inviteMember: vi.fn(), listMembers: vi.fn() }));
vi.mock("@/lib/api/settings", () => ({ changeRole: vi.fn(), listInvitations: vi.fn(), removeMember: vi.fn(), revokeInvitation: vi.fn(), transferOwnership: vi.fn(), listCreditPacks: vi.fn(), purchasePack: vi.fn(), setAutoTopup: vi.fn(), getWorkspace: vi.fn(), updateWorkspace: vi.fn(), deleteWorkspace: vi.fn() }));
vi.mock("@/lib/api/prompts", () => ({ createPrompt: vi.fn(), getDisplacements: vi.fn(), getMatrix: vi.fn(), listPrompts: vi.fn(), renameTopic: vi.fn(), updatePrompt: vi.fn(), previewPromptActivation: vi.fn(), activatePrompts: vi.fn(), generateBatch: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ getTopics: vi.fn() }));
vi.mock("@/lib/api/tracking", () => ({ estimateRun: vi.fn(), triggerDeepScan: vi.fn(), undoRun: vi.fn() }));
vi.mock("@/components/settings/ApiKeysPanel", () => ({ ApiKeysPanel: () => null }));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, prompts_cap: 10, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC", user: { user_id: "u1", email: "me@example.com" } }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100, reserved: 0, auto_topup: { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false } }), projects: q([project]), zeroProjectTier: false, projectsMax: 10 }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/prompts",
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: "acme" }),
}));
import * as session from "@/lib/api/session";
import * as workspaces from "@/lib/api/workspaces";
import * as settings from "@/lib/api/settings";
import * as prompts from "@/lib/api/prompts";
import * as projects from "@/lib/api/projects";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const ws = (role: string) => ok([{ workspace_id: "w1", name: "W", slug: "w", role, plan_key: "business", status: "active", relationship: "owned" }]);
const me = (role: string, project_scope: string[] | null = null) => ({ id: "m0", user_id: "u1", name: "Me", email: "me@example.com", role, project_scope, joined_at: "2026-01-01T00:00:00.000Z", last_active_at: null });
const other = (role: string) => ({ id: "m2", user_id: "u2", name: "Ada Admin", email: "ada@example.com", role, project_scope: null, joined_at: "2026-01-01T00:00:00.000Z", last_active_at: null });

function setup(role: string, scope: string[] | null = null) {
  vi.mocked(session.listWorkspaces).mockResolvedValue(ws(role) as never);
  vi.mocked(workspaces.listMembers).mockResolvedValue(ok([me(role, scope), other("admin")]) as never);
  vi.mocked(settings.listInvitations).mockResolvedValue(ok([]) as never);
  vi.mocked(settings.listCreditPacks).mockResolvedValue(ok([{ key: "starter", display_name: "Starter Vault", credits: 1000, price_usd: "15.00", currency: "usd", min_plan_key: null }]) as never);
  vi.mocked(session.getWallet).mockResolvedValue(ok({ available: 5, included_balance: 0, purchased_balance: 5, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01", lifetime_granted: 0, lifetime_purchased: 0, lifetime_spent: 0, auto_topup: { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false } }) as never);
  vi.mocked(prompts.getMatrix).mockResolvedValue(ok({ engine_keys: ["chatgpt"], engines: [], prompts: [{ prompt_id: "pr1", text: "best crm", intent_archetype: "comparison", funnel_stage: "consideration", is_priority: false, cells: [] }] }) as never);
  vi.mocked(prompts.listPrompts).mockResolvedValue(
    ok({
      prompts: [
        { id: "pr1", text: "best crm", status: "active", cluster_id: null, stability_score: null, generation_source: "generated" },
        { id: "pr2", text: "old one", status: "archived", cluster_id: null, stability_score: null, generation_source: "manual" },
      ],
      summary: { active: 1, paused: 0, archived: 1, cap: 10 },
    }) as never,
  );
  vi.mocked(prompts.getDisplacements).mockResolvedValue(ok([]) as never);
  vi.mocked(projects.getTopics).mockResolvedValue(ok([]) as never);
}

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>);

describe("STORY-019 Prompts: prompt:write", () => {
  it("STORY-019 a viewer sees Generate, Add, Reactivate and the row actions disabled, each with the reason", async () => {
    setup("viewer");
    wrap(<PromptsSection />);
    const gen = await screen.findByRole("button", { name: /generate prompts/i });
    await waitFor(() => expect(gen).toBeDisabled());
    expect(gen).toHaveAccessibleDescription("Requires Owner, Admin or Manager access");
    expect(screen.getByRole("button", { name: /add manually/i })).toBeDisabled();
    await userEvent.click(await screen.findByRole("button", { name: /actions for best crm/i }));
    for (const name of [/mark as priority/i, /pause tracking/i, /archive/i]) {
      const item = await screen.findByRole("menuitem", { name });
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item).toHaveTextContent("Requires Owner, Admin or Manager access");
    }
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: /archived and candidate prompts/i }));
    const reactivate = await screen.findByRole("button", { name: "Reactivate" });
    expect(reactivate).toBeDisabled();
    expect(reactivate).toHaveAccessibleDescription("Requires Owner, Admin or Manager access");
  });

  it("STORY-019 an owner sees the same controls enabled and no reason text", async () => {
    setup("owner");
    wrap(<PromptsSection />);
    const gen = await screen.findByRole("button", { name: /generate prompts/i });
    await waitFor(() => expect(gen).toBeEnabled());
    expect(screen.getByRole("button", { name: /add manually/i })).toBeEnabled();
    expect(document.querySelector("[data-permission-reason]")).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: /actions for best crm/i }));
    expect(await screen.findByRole("menuitem", { name: /archive/i })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("STORY-019 a manager whose project_scope includes this project is enabled", async () => {
    setup("manager", ["p1"]);
    wrap(<PromptsSection />);
    const gen = await screen.findByRole("button", { name: /generate prompts/i });
    await waitFor(() => expect(gen).toBeEnabled());
  });

  it("STORY-019 a manager scoped to other projects sees it disabled with 'outside your project access'", async () => {
    setup("manager", ["some-other-project"]);
    wrap(<PromptsSection />);
    const gen = await screen.findByRole("button", { name: /generate prompts/i });
    await waitFor(() => expect(gen).toHaveAccessibleDescription("outside your project access"));
    expect(gen).toBeDisabled();
    expect(screen.getByRole("button", { name: /add manually/i })).toBeDisabled();
  });
});

describe("STORY-019 deep scan: tracking:trigger", () => {
  const sc = { engines: [] } as never;
  const panel = () => wrap(<SchedulePanel ws="w1" project={{ id: "p1", name: "Acme", prompts_active: 5 }} sc={sc} price={20} available={100} prioritySubset={null} timeZone="UTC" />);

  it("STORY-019 an analyst sees 'Run deep scan now' disabled with the reason; the price stays on the control", async () => {
    setup("analyst");
    panel();
    const btn = await screen.findByRole("button", { name: /run deep scan now/i });
    await waitFor(() => expect(btn).toHaveAccessibleDescription("Requires Owner, Admin or Manager access"));
    expect(btn).toBeDisabled();
    expect(btn).toHaveTextContent(/20/);
  });

  it("STORY-019 an owner has it enabled; a manager out of scope does not", async () => {
    setup("owner");
    panel();
    await waitFor(() => expect(screen.getByRole("button", { name: /run deep scan now/i })).toBeEnabled());
    cleanup();
    setup("manager", ["elsewhere"]);
    panel();
    const btn = await screen.findByRole("button", { name: /run deep scan now/i });
    await waitFor(() => expect(btn).toHaveAccessibleDescription("outside your project access"));
    expect(btn).toBeDisabled();
  });
});

describe("STORY-019 Team settings: member and ownership permissions", () => {
  it("STORY-019 an analyst sees change-role, remove, invite and transfer disabled with their own reasons", async () => {
    setup("analyst");
    wrap(<TeamSettings />);
    const select = await screen.findByRole("combobox", { name: /role for ada admin/i });
    await waitFor(() => expect(select).toBeDisabled());
    expect(select).toHaveAccessibleDescription("Requires Owner or Admin access");
    expect(screen.getByRole("button", { name: /send invitation/i })).toBeDisabled();
    const transfer = screen.getByRole("button", { name: /transfer ownership…/i });
    expect(transfer).toBeDisabled();
    expect(transfer).toHaveAccessibleDescription("Requires Owner access");
    await userEvent.click(screen.getByRole("button", { name: /actions for ada admin/i }));
    const remove = await screen.findByRole("menuitem", { name: /remove from workspace/i });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).toHaveTextContent("Requires Owner or Admin access");
  });

  it("STORY-019 an admin can change roles and remove, but transfer needs the Owner", async () => {
    setup("admin");
    wrap(<TeamSettings />);
    const select = await screen.findByRole("combobox", { name: /role for ada admin/i });
    await waitFor(() => expect(select).toBeEnabled());
    const transfer = screen.getByRole("button", { name: /transfer ownership…/i });
    expect(transfer).toBeDisabled();
    expect(transfer).toHaveAccessibleDescription("Requires Owner access");
  });

  it("STORY-019 an owner has transfer enabled (an admin exists to receive it)", async () => {
    setup("owner");
    wrap(<TeamSettings />);
    const transfer = await screen.findByRole("button", { name: /transfer ownership…/i });
    await waitFor(() => expect(transfer).toBeEnabled());
    expect(within(document.body).queryByText("Requires Owner access")).toBeNull();
  });
});

describe("STORY-019 Billing: billing:write", () => {
  it("STORY-019 a viewer sees Buy disabled naming Owner or Admin; an admin can buy", async () => {
    setup("viewer");
    wrap(<CreditPacks ws="w1" />);
    const buy = await screen.findByRole("button", { name: /buy starter vault/i });
    await waitFor(() => expect(buy).toHaveAccessibleDescription("Requires Owner or Admin access"));
    expect(buy).toBeDisabled();
    cleanup();
    setup("admin");
    wrap(<CreditPacks ws="w1" />);
    await waitFor(() => expect(screen.getByRole("button", { name: /buy starter vault/i })).toBeEnabled());
  });

  it("STORY-019 a manager sees auto top-up 'Set up' disabled with the reason", async () => {
    setup("manager");
    wrap(<BillingSettings />);
    const setUp = await screen.findByRole("button", { name: "Set up" });
    await waitFor(() => expect(setUp).toHaveAccessibleDescription("Requires Owner or Admin access"));
    expect(setUp).toBeDisabled();
  });
});

describe("STORY-019 AC1 Workspace settings: workspace:delete", () => {
  const workspace = { id: "w1", name: "W", slug: "w", timezone: "UTC", region: "us-east-1", deletion_scheduled_at: null };
  const stub = (role: string) => {
    setup(role);
    vi.mocked(settings.getWorkspace).mockResolvedValue(ok(workspace) as never);
  };

  it("STORY-019 AC1: an admin sees 'Delete workspace…' DISABLED (not hidden) naming the matrix's granted_to, never a hardcoded role check", async () => {
    stub("admin");
    wrap(<WorkspaceSettings />);
    const del = await screen.findByRole("button", { name: /delete workspace…/i });
    await waitFor(() => expect(del).toHaveAccessibleDescription("Requires Owner access"));
    expect(del).toBeDisabled();
  });

  it("STORY-019 AC1: an owner has it enabled with no reason, and the confirmation warns of the step-up the matrix declares", async () => {
    stub("owner");
    wrap(<WorkspaceSettings />);
    const del = await screen.findByRole("button", { name: /delete workspace…/i });
    await waitFor(() => expect(del).toBeEnabled());
    expect(document.querySelector("[data-permission-reason]")).toBeNull();
    await userEvent.click(del);
    expect(await screen.findByText(/you may be asked to sign in again/i)).toBeTruthy();
  });
});
