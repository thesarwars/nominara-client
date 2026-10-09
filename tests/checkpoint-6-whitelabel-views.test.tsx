import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/lib/api/contract";

/** Checkpoint 6 (FE): the share-link access log is paged; the screen offers "Load more" and never pretends a first page is the whole log. */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ ws: "w1", me: { data: { timezone: "UTC" } }, projects: { data: [] }, ents: { data: { plan_key: "growth", entitlements: {} } } }),
}));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [] }) }));
vi.mock("@/lib/api/settings", () => ({ saveTheme: vi.fn() }));
vi.mock("@/lib/api/reports", () => ({ getShareTokenViews: vi.fn(), listSchedules: vi.fn(), listShareTokens: vi.fn(), listThemes: vi.fn(), revokeShareToken: vi.fn() }));
import * as reports from "@/lib/api/reports";
import { WhitelabelSettings } from "@/components/settings/WhitelabelSettings";

const r = vi.mocked(reports);
const ok = <T,>(data: T, next: string | null = null): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null, pagination: { cursor_next: next, has_more: next !== null, limit: 1 } }) as ApiResult<T>;
const fail = (): ApiResult<never> => ({ ok: false, status: 500, error: { code: "internal_error", message: "boom", request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const token = { id: "k1", label: "Client A", token_prefix: "abcd1234", scope_project_ids: [] as string[], scope_tabs: [] as ("overview")[], hide_competitors: false, hide_costs: true, timeframe_lock: null, theme_id: null, allowed_email_domains: [] as string[], view_count: 2, max_views: null, expires_at: null, revoked_at: null, created_at: "2026-10-01T00:00:00Z", last_viewed_at: null, password_required: true };
const view = (geo: string) => ({ at: "2026-10-02T10:00:00Z", ip: "x", geo, user_agent: "Chrome", pages: 3, duration_s: 120, authenticated: false });

beforeEach(() => {
  vi.resetAllMocks();
  r.listThemes.mockResolvedValue(ok([]));
  r.listSchedules.mockResolvedValue(ok([]));
  r.listShareTokens.mockResolvedValue(ok([token]));
});
afterEach(cleanup);

async function openLog() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WhitelabelSettings />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Actions for Client A" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: /view access log/i }));
}

describe("checkpoint-6 FE: share-link views are paged", () => {
  it("NEW-E-7 FE: the access log shows the first page with Load more, and Load more appends the next page by cursor", async () => {
    r.getShareTokenViews.mockResolvedValueOnce(ok([view("US · NY")], "v2")).mockResolvedValueOnce(ok([view("DE · BE")], null));
    await openLog();
    expect(await screen.findByText(/US · NY/)).toBeTruthy();
    expect(screen.queryByText(/DE · BE/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /load more/i }));
    expect(await screen.findByText(/DE · BE/)).toBeTruthy();
    expect(screen.getByText(/US · NY/)).toBeTruthy();
    expect(r.getShareTokenViews).toHaveBeenNthCalledWith(2, "k1", "v2");
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
  });

  it("NEW-E-7 FE: on the last page there is no Load more", async () => {
    r.getShareTokenViews.mockResolvedValue(ok([view("US · NY")], null));
    await openLog();
    expect(await screen.findByText(/US · NY/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
  });

  it("NEW-E-7 FE: a failed access log is an error with Retry, not an empty log", async () => {
    r.getShareTokenViews.mockResolvedValueOnce(fail()).mockResolvedValueOnce(ok([view("US · NY")], null));
    await openLog();
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/US · NY/)).toBeTruthy();
    await waitFor(() => expect(r.getShareTokenViews).toHaveBeenCalledTimes(2));
  });
});
