import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// STORY-145: the zero-project tier (tools-first layout) is `projects.max === 0 AND the workspace holds no projects`.
// A workspace downgraded to free that still has paused projects (STORY-077: a downgrade pauses, never deletes) keeps its matrix.
const getMe = vi.fn();
const getEntitlements = vi.fn();
const getWallet = vi.fn();
const listProjects = vi.fn();
vi.mock("@/lib/api/session", () => ({ getMe: () => getMe(), getEntitlements: () => getEntitlements(), getWallet: () => getWallet(), listWorkspaces: vi.fn(), getAccessGrants: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ listProjects: () => listProjects() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { useShell } from "@/components/shell/useShell";

const ok = <T,>(data: T) => ({ ok: true as const, data, wallet: null });
const fail = { ok: false as const, status: 503, error: { code: "degraded", message: "down", request_id: "" }, wallet: null };
const ents = (max: number | null) => ok({ entitlements: { "projects.max": { value: max, live: true } } });
const project = (id: string, status: string) => ({ id, status });

function run(entitlements: unknown, projects: unknown) {
  getMe.mockResolvedValue(ok({ active_workspace_id: "ws-1" }));
  getWallet.mockResolvedValue(ok({ available: 0, reserved: 0 }));
  getEntitlements.mockResolvedValue(entitlements);
  listProjects.mockResolvedValue(projects);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useShell(), { wrapper });
}

afterEach(() => vi.clearAllMocks());

describe("STORY-145 useShell zeroProjectTier", () => {
  it("STORY-145 AC1: free plan with no projects is the zero-project tier (tools-first)", async () => {
    const { result } = run(ents(0), ok([]));
    await waitFor(() => expect(result.current.projects.isSuccess && result.current.projectsMax === 0).toBe(true));
    expect(result.current.zeroProjectTier).toBe(true);
  });

  it("STORY-145 AC1: free plan whose paused projects still exist keeps the matrix", async () => {
    const { result } = run(ents(0), ok([project("a", "paused"), project("b", "paused")]));
    await waitFor(() => expect(result.current.projects.isSuccess && result.current.projectsMax === 0).toBe(true));
    expect(result.current.zeroProjectTier).toBe(false);
  });

  it("STORY-145 AC2: a failed entitlements read is not a zero-project plan", async () => {
    const { result } = run(fail, ok([]));
    await waitFor(() => expect(result.current.projects.isSuccess && result.current.ents.isError).toBe(true));
    expect(result.current.zeroProjectTier).toBe(false);
  });

  it("STORY-145 AC2: a failed or pending projects read is not proof of an empty workspace", async () => {
    const { result } = run(ents(0), fail);
    expect(result.current.zeroProjectTier).toBe(false);
    await waitFor(() => expect(result.current.projects.isError).toBe(true));
    expect(result.current.zeroProjectTier).toBe(false);
  });

  it("STORY-145 AC1: a paid plan with no projects yet is not the zero-project tier", async () => {
    const { result } = run(ents(10), ok([]));
    await waitFor(() => expect(result.current.projects.isSuccess && result.current.projectsMax === 10).toBe(true));
    expect(result.current.zeroProjectTier).toBe(false);
  });
});
