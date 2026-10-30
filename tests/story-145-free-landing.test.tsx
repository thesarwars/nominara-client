import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandCenter } from "@/components/command-center/CommandCenter";
import { ToolsHome } from "@/components/command-center/ToolsHome";

// STORY-145 AC3: a finished signup on the free tier lands on `/`, which renders something. FR-DASH-07: on the zero-project
// tier `/` hands over to `/tools`, which renders the launcher and the "what a paid plan adds" card — never a blank page,
// and never the matrix. The tier itself is pinned in tests/story-145-zero-tier.test.tsx.
const shell = vi.fn();
const replace = vi.fn();
const summaryFn = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: (...a: unknown[]) => summaryFn(...a), getActionItems: async () => ({ ok: true, data: { items: [], next: null }, wallet: null }) }));
vi.mock("@/lib/api/tools", () => ({ listToolRuns: async () => ({ ok: true, data: [], wallet: null }), pinToolRun: vi.fn() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWalletSink: () => undefined, useWorkspaceTimezone: () => "UTC" }));

const state = (zeroProjectTier: boolean) => ({
  me: { data: { persona: null, user: { user_id: "u-1" } } },
  ws: "ws-1",
  ents: { data: { plan_key: zeroProjectTier ? "free" : "starter", entitlements: { "projects.max": { value: zeroProjectTier ? 0 : 1, live: true } } } },
  wallet: { data: { available: 50, reserved: 0 } },
  zeroProjectTier,
  projectsMax: zeroProjectTier ? 0 : 1,
  tier: zeroProjectTier ? "zero" : "normal",
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("STORY-145 free-signup landing", () => {
  it("STORY-145 AC3: `/` on the zero-project tier replaces itself with /tools and fetches no matrix", async () => {
    shell.mockReturnValue(state(true));
    const { container } = wrap(<CommandCenter />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/tools"));
    expect(summaryFn).not.toHaveBeenCalled();
    expect(container.querySelector("article")).toBeNull();
  });

  it("STORY-145 AC3: `/` on a tier with projects does not redirect", () => {
    shell.mockReturnValue(state(false));
    summaryFn.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "down", request_id: "" }, wallet: null });
    wrap(<CommandCenter />);
    expect(replace).not.toHaveBeenCalledWith("/tools");
  });

  it("STORY-145 AC3: /tools on the zero-project tier renders the launcher, the history empty state and the paid-plan card", async () => {
    shell.mockReturnValue(state(true));
    wrap(<ToolsHome />);
    expect(screen.getByRole("heading", { level: 1, name: "Tools" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Schema Builder/ })).toBeTruthy();
    expect(screen.getByText("Track a brand over time")).toBeTruthy();
    expect(await screen.findByText("No tool runs yet")).toBeTruthy();
  });

  it("STORY-145 AC3: the paid-plan card is only for the zero-project tier", async () => {
    shell.mockReturnValue(state(false));
    wrap(<ToolsHome />);
    expect(await screen.findByText("No tool runs yet")).toBeTruthy();
    expect(screen.queryByText("Track a brand over time")).toBeNull();
  });
});
