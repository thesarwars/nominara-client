import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "@/components/feedback/toast";
import { fail } from "./helpers/plan-change";

/**
 * The owner saw "Couldn't save — this endpoint requires an If-Match header carrying the current ETag" when changing the
 * timezone. The save must echo the ETag the screen loaded; a stale ETag (someone else saved first) reloads the row.
 */
// `me` as the real shell always serves it: useCan (STORY-019) reads the caller from it.
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "w1", me: { data: { user: { user_id: "u1" } } }, ents: { data: { plan_key: "growth", entitlement_version: 1, entitlements: {} } } }) }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [{ workspace_id: "w1", role: "owner" }] }) }));
vi.mock("@/lib/api/settings", () => ({ getWorkspace: vi.fn(), updateWorkspace: vi.fn(), deleteWorkspace: vi.fn() }));
import * as settings from "@/lib/api/settings";
import { WorkspaceSettings } from "@/components/settings/WorkspaceSettings";

const s = vi.mocked(settings);
const row = { id: "w1", name: "thesarwars", slug: "thesarwars", org_type: "in_house", region: "us-east-1", timezone: "UTC", plan_key: "growth", entitlement_version: 1, status: "active", created_at: "x", updated_at: "x", deletion_scheduled_at: null };
const served = (over: Partial<typeof row>, etag: string) => ({ ok: true, status: 200, data: { ...row, ...over }, wallet: null, etag }) as never;

const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><WorkspaceSettings /></QueryClientProvider>);
const pickDhaka = async () => {
  await userEvent.selectOptions(await screen.findByRole("combobox"), "Asia/Dhaka");
  await userEvent.click(screen.getByRole("button", { name: /save changes/i }));
};

beforeEach(() => {
  vi.resetAllMocks();
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);

describe("workspace settings save", () => {
  it("sends the loaded ETag as If-Match, and the next save uses the ETag the update returned", async () => {
    s.getWorkspace.mockResolvedValue(served({}, '"v1"'));
    s.updateWorkspace.mockResolvedValueOnce(served({ timezone: "Asia/Dhaka" }, '"v2"')).mockResolvedValueOnce(served({ timezone: "UTC" }, '"v3"'));
    wrap();
    await pickDhaka();
    await waitFor(() => expect(s.updateWorkspace).toHaveBeenCalledWith("w1", { name: undefined, timezone: "Asia/Dhaka" }, '"v1"'));
    await waitFor(() => expect(useToasts.getState().toasts.map((t) => t.title)).toContain("Workspace saved"));
    await userEvent.selectOptions(screen.getByRole("combobox"), "UTC");
    await userEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(s.updateWorkspace).toHaveBeenLastCalledWith("w1", { name: undefined, timezone: "UTC" }, '"v2"'));
  });

  it("a 409 (changed elsewhere) reloads the workspace and says so, instead of a raw error", async () => {
    s.getWorkspace.mockResolvedValueOnce(served({}, '"v1"')).mockResolvedValue(served({ name: "renamed" }, '"v5"'));
    s.updateWorkspace.mockResolvedValue(fail(409, "conflict") as never);
    wrap();
    await pickDhaka();
    await waitFor(() => expect(s.getWorkspace).toHaveBeenCalledTimes(2));
    const titles = useToasts.getState().toasts.map((t) => t.title);
    expect(titles).toContain("Workspace changed elsewhere");
    expect(titles).not.toContain("Couldn't save");
  });
});
