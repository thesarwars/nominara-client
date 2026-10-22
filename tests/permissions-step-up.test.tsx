import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceSettings } from "@/components/settings/WorkspaceSettings";
import type { ApiResult } from "@/lib/api/contract";

/**
 * STORY-019 AC1 (review round 1): the "sign in again" warning follows the matrix's `step_up` for workspace:delete,
 * not the old unconditional copy. permissions-ui.test.tsx proves the line shows where the matrix declares step_up; this
 * file serves a matrix where it does NOT, and the line must be absent. Only `step_up` is changed; access is the real one.
 */
vi.mock("@nominara/client", async (importOriginal) => {
  const real = await importOriginal<typeof import("@nominara/client")>();
  const m = real.PERMISSION_MATRIX;
  return {
    ...real,
    PERMISSION_MATRIX: {
      ...m,
      by_role: { ...m.by_role, owner: { ...m.by_role.owner, "workspace:delete": { ...m.by_role.owner["workspace:delete"], step_up: false } } },
    },
  };
});
vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/session", () => ({ listWorkspaces: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ listMembers: vi.fn() }));
vi.mock("@/lib/api/settings", () => ({ getWorkspace: vi.fn(), updateWorkspace: vi.fn(), deleteWorkspace: vi.fn() }));
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC", user: { user_id: "u1", email: "me@example.com" } }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }) }),
}));
import * as session from "@/lib/api/session";
import * as settings from "@/lib/api/settings";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null, etag: '"1"' }) as ApiResult<T>;

afterEach(cleanup);

describe("STORY-019 AC1 · workspace:delete step-up comes from the matrix", () => {
  it("STORY-019 AC1: an owner whose matrix cell has step_up false is NOT told they may be asked to sign in again", async () => {
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([{ workspace_id: "w1", name: "W", slug: "w", role: "owner", plan_key: "business", status: "active", relationship: "owned" }]) as never);
    vi.mocked(settings.getWorkspace).mockResolvedValue(ok({ id: "w1", name: "W", slug: "w", timezone: "UTC", region: "us-east-1", deletion_scheduled_at: null }) as never);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><WorkspaceSettings /></QueryClientProvider>);
    const del = await screen.findByRole("button", { name: /delete workspace…/i });
    await waitFor(() => expect(del).toBeEnabled());
    await userEvent.click(del);
    expect(await screen.findByText(/to confirm\./i)).toBeTruthy();
    expect(screen.queryByText(/you may be asked to sign in again/i)).toBeNull();
  });
});
