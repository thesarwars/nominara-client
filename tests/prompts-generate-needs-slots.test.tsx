import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PromptsSection } from "@/components/prompts/PromptsSection";
import type { ApiResult } from "@/lib/api/contract";

/**
 * STORY-086 (found while explaining the e2e regression): "Generate prompts" preselects against the slot count the section shows
 * at click time. Before GET /prompts returns, there is no summary, so slots falls back to the project's cap (50) and every variant
 * is preselected; when the summary lands (3 left) the picked set is 15 over 3 slots and no quote is ever requested. A false slot
 * count is a number the operator would act on, so the control stays disabled until the summary is known.
 */
vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/session", () => ({ listWorkspaces: vi.fn(), getWallet: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ listMembers: vi.fn() }));
vi.mock("@/lib/api/prompts", () => ({ createPrompt: vi.fn(), getDisplacements: vi.fn(), getMatrix: vi.fn(), listPrompts: vi.fn(), renameTopic: vi.fn(), updatePrompt: vi.fn(), previewPromptActivation: vi.fn(), activatePrompts: vi.fn(), generateBatch: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ getTopics: vi.fn() }));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, prompts_cap: 50, status: "active" };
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
import * as prompts from "@/lib/api/prompts";
import * as projects from "@/lib/api/projects";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

it("STORY-086 Generate prompts is disabled until the prompt summary (slots left) has loaded, then enabled", async () => {
  vi.mocked(session.listWorkspaces).mockResolvedValue(ok([{ workspace_id: "w1", name: "W", slug: "w", role: "owner", plan_key: "business", status: "active", relationship: "owned" }]) as never);
  vi.mocked(workspaces.listMembers).mockResolvedValue(ok([{ id: "m0", user_id: "u1", name: "Me", email: "me@example.com", role: "owner", project_scope: null, joined_at: "2026-01-01T00:00:00.000Z", last_active_at: null }]) as never);
  vi.mocked(session.getWallet).mockResolvedValue(ok({ available: 5, reserved: 0 }) as never);
  vi.mocked(prompts.getMatrix).mockResolvedValue(ok({ engine_keys: [], engines: [], prompts: [] }) as never);
  vi.mocked(prompts.getDisplacements).mockResolvedValue(ok([]) as never);
  vi.mocked(projects.getTopics).mockResolvedValue(ok([]) as never);
  let release!: () => void;
  vi.mocked(prompts.listPrompts).mockImplementation(
    () => new Promise((res) => { release = () => res(ok({ prompts: [], summary: { active: 47, paused: 0, archived: 0, cap: 50 } }) as never); }),
  );
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PromptsSection /></QueryClientProvider>);
  const gen = await screen.findByRole("button", { name: /generate prompts/i });
  await waitFor(() => expect(session.listWorkspaces).toHaveBeenCalled());
  expect(gen).toBeDisabled();
  release();
  await waitFor(() => expect(gen).toBeEnabled());
});
