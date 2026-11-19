import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PromptsSection } from "@/components/prompts/PromptsSection";
import type { ApiResult } from "@/lib/api/contract";

// STORY-077 (review round 1): the API now REFUSES a resume that would take the active prompt count above the plan
// (403 entitlement_exceeded) — the cut-over leaves more paused prompts than the cap. The hazard on this side: "Resume
// tracking" failing silently, so the customer presses it again and again with no idea why nothing happens. The refusal
// is said, with the server's own words.

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/session", () => ({ listWorkspaces: vi.fn(), getWallet: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ listMembers: vi.fn() }));
vi.mock("@/lib/api/prompts", () => ({ createPrompt: vi.fn(), getDisplacements: vi.fn(), getMatrix: vi.fn(), listPrompts: vi.fn(), renameTopic: vi.fn(), updatePrompt: vi.fn(), previewPromptActivation: vi.fn(), activatePrompts: vi.fn(), generateBatch: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ getTopics: vi.fn() }));
vi.mock("@/lib/api/tracking", () => ({ estimateRun: vi.fn(), triggerDeepScan: vi.fn(), undoRun: vi.fn() }));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 41, prompts_cap: 40, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC", user: { user_id: "u1", email: "me@example.com" } }), ws: "w1", ents: q({ plan_key: "growth", entitlements: {} }), wallet: q({ available: 100, reserved: 0, auto_topup: { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false } }), projects: q([project]), zeroProjectTier: false, projectsMax: 3 }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/prompts",
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: "acme" }),
}));
import * as session from "@/lib/api/session";
import * as workspaces from "@/lib/api/workspaces";
import * as prompts from "@/lib/api/prompts";
import * as projects from "@/lib/api/projects";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const refused = {
  ok: false,
  status: 403,
  error: { code: "entitlement_exceeded", message: "this plan allows 40 active prompts per project", details: { key: "prompts.max_per_project", limit: 40, current: 40 }, request_id: "r" },
  wallet: null,
} as unknown as ApiResult<never>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(session.listWorkspaces).mockResolvedValue(ok([{ workspace_id: "w1", name: "W", slug: "w", role: "owner", plan_key: "growth", status: "active", relationship: "owned" }]) as never);
  vi.mocked(workspaces.listMembers).mockResolvedValue(ok([{ id: "m0", user_id: "u1", name: "Me", email: "me@example.com", role: "owner", project_scope: null, joined_at: "2026-01-01T00:00:00.000Z", last_active_at: null }]) as never);
  vi.mocked(prompts.getMatrix).mockResolvedValue(ok({ engine_keys: ["chatgpt"], engines: [], prompts: [{ prompt_id: "pr1", text: "best crm", intent_archetype: "comparison", funnel_stage: "consideration", is_priority: false, cells: [] }] }) as never);
  vi.mocked(prompts.listPrompts).mockResolvedValue(
    ok({
      prompts: [{ id: "pr1", text: "best crm", status: "paused", paused_by_downgrade_at: "2026-11-01T00:00:00.000Z", cluster_id: null, stability_score: null, generation_source: "generated" }],
      summary: { active: 40, paused: 1, archived: 0, cap: 40 },
    }) as never,
  );
  vi.mocked(prompts.getDisplacements).mockResolvedValue(ok([]) as never);
  vi.mocked(projects.getTopics).mockResolvedValue(ok([]) as never);
  vi.mocked(prompts.updatePrompt).mockResolvedValue(refused as never);
});
afterEach(cleanup);
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>);

describe("STORY-077 · a refused resume is said, not swallowed", () => {
  it("Resume tracking over the plan's cap shows the server's refusal and how to make room", async () => {
    wrap(<PromptsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /actions for best crm/i }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /resume tracking/i }));
    await waitFor(() => expect(prompts.updatePrompt).toHaveBeenCalledWith("pr1", { status: "active" }));
    const alert = await screen.findByRole("alert");
    // Review round 3: built from details (key, limit), not the server's lowercase message pasted into a sentence.
    expect(alert.textContent).toBe("Your plan allows 40 active prompts in this project. Pause or archive an active prompt to make room, or upgrade your plan.");
  });

  it("review round 3 · a workspace-wide refusal (prompts.max_total) says the limit is across the workspace, and that room comes from an ACTIVE prompt in any project", async () => {
    vi.mocked(prompts.updatePrompt).mockResolvedValue({
      ok: false,
      status: 403,
      error: { code: "entitlement_exceeded", message: "this plan allows 30 active prompts in the workspace", details: { key: "prompts.max_total", limit: 30, current: 30 }, request_id: "r" },
      wallet: null,
    } as never);
    wrap(<PromptsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /actions for best crm/i }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /resume tracking/i }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Your plan allows 30 active prompts across the workspace. Pause or archive an active prompt in any project to make room, or upgrade your plan.");
  });

  it("review round 3 · a refusal with no usable details still reads as a sentence, never the raw message", async () => {
    vi.mocked(prompts.updatePrompt).mockResolvedValue({
      ok: false,
      status: 403,
      error: { code: "entitlement_exceeded", message: "lowercase server words", request_id: "r" },
      wallet: null,
    } as never);
    wrap(<PromptsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /actions for best crm/i }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /resume tracking/i }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Your plan has no room to track another prompt. Pause or archive an active prompt to make room, or upgrade your plan.");
  });

  // Round-3 review (major): the row PATCH also serves "Mark as priority", which the server refuses with
  // scan.priority_subset_size. Pausing or archiving an active prompt frees no priority slot, so the resume advice is wrong
  // there: a priority refusal says the priority limit and how to free one.
  it("review round 4 · a refused 'Mark as priority' says the priority limit and never offers the resume advice", async () => {
    vi.mocked(prompts.updatePrompt).mockResolvedValue({
      ok: false,
      status: 403,
      error: { code: "entitlement_exceeded", message: "this plan allows 5 priority prompts", details: { key: "scan.priority_subset_size", limit: 5, current: 5 }, request_id: "r" },
      wallet: null,
    } as never);
    wrap(<PromptsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /actions for best crm/i }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /mark as priority/i }));
    await waitFor(() => expect(prompts.updatePrompt).toHaveBeenCalledWith("pr1", { is_priority: true }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Your plan allows 5 priority prompts in this project. Remove priority from another prompt first, or upgrade your plan.");
    expect(alert.textContent).not.toMatch(/track another prompt|Pause or archive/);
  });

  it("review round 4 · a refused non-resume action with no sentence of its own shows the server's message, never the resume advice", async () => {
    vi.mocked(prompts.updatePrompt).mockResolvedValue({
      ok: false,
      status: 403,
      error: { code: "entitlement_exceeded", message: "This plan allows 40 active prompts per project", details: { key: "prompts.max_per_project", limit: 40, current: 40 }, request_id: "r" },
      wallet: null,
    } as never);
    wrap(<PromptsSection />);
    await userEvent.click(await screen.findByRole("button", { name: /actions for best crm/i }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /archive/i }));
    const alert = await screen.findByRole("alert");
    // STORY-087 AC25 changed this on purpose: the server's sentence is kept and the plan that raises the limit is named after it.
    expect(alert.textContent).toBe("This plan allows 40 active prompts per project. The Business plan raises this limit, and an add-on can too.");
    expect(alert.textContent).not.toMatch(/pause or archive/i);
  });
});
