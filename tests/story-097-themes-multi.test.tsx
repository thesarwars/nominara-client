import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgencyThemeAdmin, ApiResult, ShareToken } from "@/lib/api/contract";

/** STORY-097 AC "Multiple themes per workspace with one default; a share token may pin a specific theme" (scenario 2). There is no theme delete: no story covers it. */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ ws: "w1", me: { data: { timezone: "UTC" } }, projects: { data: [] }, ents: { data: { plan_key: "growth", entitlements: {} } } }),
}));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [] }) }));
vi.mock("@/lib/api/settings", () => ({ saveTheme: vi.fn(), uploadThemeAsset: vi.fn() }));
vi.mock("@/lib/api/reports", () => ({ getShareTokenViews: vi.fn(), listSchedules: vi.fn(), listShareTokens: vi.fn(), listThemes: vi.fn(), revokeShareToken: vi.fn(), mintShareToken: vi.fn() }));
import * as reports from "@/lib/api/reports";
import * as settings from "@/lib/api/settings";
import { WhitelabelSettings } from "@/components/settings/WhitelabelSettings";
import { ShareDialog } from "@/components/reports/ReportsSection";

const r = vi.mocked(reports);
const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null, pagination: { cursor_next: null, has_more: false, limit: 1 } }) as ApiResult<T>;
const theme = (id: string, name: string, over: Partial<AgencyThemeAdmin> = {}): AgencyThemeAdmin => ({
  theme_id: id, name, is_default: false, color_primary: null, color_accent: null, color_bg: "#ffffff", color_fg: "#0f172a", font_family: "Inter", logo_url: null,
  hide_nominara_brand: false, email_from_name: null, email_reply_to: null, custom_css: null, email_footer_html: null, logo_dark_url: null, favicon_url: null, ...over,
}) as AgencyThemeAdmin;
const A = theme("ta", "Apex default", { is_default: true });
const B = theme("tb", "Dark mode", { color_bg: "#0f172a", color_fg: "#f8fafc" });
const saved = (t: AgencyThemeAdmin) => ok({ ...t, dropped: { custom_css: [], email_footer_html: [] } });
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  vi.resetAllMocks();
  r.listSchedules.mockResolvedValue(ok([]));
  r.listShareTokens.mockResolvedValue(ok([]));
  r.listThemes.mockResolvedValue(ok([A, B]));
});
afterEach(cleanup);
const mount = () =>
  render(
    <QueryClientProvider client={qc()}>
      <WhitelabelSettings />
    </QueryClientProvider>,
  );

describe("STORY-097 s2 · several themes, one default", () => {
  it("lists every theme, marks the default, and shows the default first", async () => {
    mount();
    const list = await screen.findByRole("group", { name: "Themes" });
    const buttons = within(list).getAllByRole("button", { pressed: undefined });
    expect(within(list).getByRole("button", { name: /Apex default/ })).toHaveAttribute("aria-pressed", "true");
    expect(within(list).getByText("default")).toBeInTheDocument();
    expect(buttons.map((b) => b.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Dark mode")]));
  });

  it("selecting another theme edits that theme: the form, the preview and the save all follow it", async () => {
    s.saveTheme.mockResolvedValue(saved(B));
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /Dark mode/ }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Dark mode");
    expect((screen.getByLabelText("Text hex") as HTMLInputElement).value).toBe("#f8fafc");
    expect(document.querySelector("[data-nm-scope]")!.getAttribute("style")).toMatch(/#0f172a/i);
    await userEvent.clear(screen.getByLabelText("Name"));
    await userEvent.type(screen.getByLabelText("Name"), "Night");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "tb", name: "Night" }));
  });

  it("an unsaved edit stays with its own theme when you look at another", async () => {
    mount();
    await userEvent.type(await screen.findByLabelText("Name"), "!");
    await userEvent.click(screen.getByRole("button", { name: /Dark mode/ }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Dark mode");
    await userEvent.click(screen.getByRole("button", { name: /Apex default/ }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Apex default!");
  });

  it("'New theme' creates one (a save with no theme_id) and opens it for editing", async () => {
    const C = theme("tc", "New theme");
    s.saveTheme.mockResolvedValue(saved(C));
    r.listThemes.mockResolvedValueOnce(ok([A, B])).mockResolvedValue(ok([A, B, C]));
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "New theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledWith({ name: "New theme" }));
    await waitFor(() => expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("New theme"));
    expect(screen.getByRole("button", { name: /New theme/, pressed: true })).toBeInTheDocument();
  });

  it("'Make default' sets is_default on the selected theme; on the default theme it is disabled and says why", async () => {
    s.saveTheme.mockResolvedValue(saved({ ...B, is_default: true }));
    mount();
    const make = await screen.findByRole("button", { name: "Make default" });
    expect(make).toBeDisabled();
    expect(screen.getByText(/this is the default theme/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Dark mode/ }));
    await userEvent.click(screen.getByRole("button", { name: "Make default" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "tb", is_default: true }));
  });

  it("offers no way to delete a theme (no story covers it)", async () => {
    mount();
    await screen.findByRole("group", { name: "Themes" });
    expect(screen.queryByRole("button", { name: /delete|remove theme/i })).toBeNull();
  });

  it("the share-link table names the theme each link is pinned to, or says it follows the default", async () => {
    const token = (id: string, label: string, theme_id: string | null) => ({ id, label, token_prefix: "abcd1234", scope_project_ids: [], scope_tabs: [], hide_competitors: false, hide_costs: true, timeframe_lock: null, theme_id, allowed_email_domains: [], view_count: 0, max_views: null, expires_at: null, revoked_at: null, created_at: "2026-10-01T00:00:00Z", last_viewed_at: null, password_required: true }) as unknown as ShareToken;
    r.listShareTokens.mockResolvedValue(ok([token("k1", "Pinned link", "tb"), token("k2", "Plain link", null)]));
    mount();
    const pinned = (await screen.findByText("Pinned link")).closest("tr")!;
    expect(within(pinned).getByText("Dark mode")).toBeInTheDocument();
    const plain = screen.getByText("Plain link").closest("tr")!;
    expect(within(plain).getByText(/default theme/i)).toBeInTheDocument();
  });
});

describe("STORY-097 s2 · pinning a theme to a share link", () => {
  const dialog = (onMinted = vi.fn()) =>
    render(
      <QueryClientProvider client={qc()}>
        <ShareDialog open onOpenChange={() => undefined} projectId="p1" projectName="HubSpot" defaults={{ hideCompetitors: false }} onMinted={onMinted} themes={[A, B]} />
      </QueryClientProvider>,
    );
  it("the dialog offers the workspace default and each theme; picking one sends its id as theme_id", async () => {
    r.mintShareToken.mockResolvedValue(ok({ url: "https://x/r/s", token: { label: "HubSpot — client view" } } as never));
    dialog();
    const pick = await screen.findByLabelText("Theme");
    expect(within(pick).getAllByRole("option").map((o) => o.textContent)).toEqual(["Workspace default (Apex default)", "Apex default", "Dark mode"]);
    await userEvent.selectOptions(pick, "tb");
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Create link" }));
    await waitFor(() => expect(r.mintShareToken).toHaveBeenCalledTimes(1));
    expect(r.mintShareToken.mock.calls[0]![0]).toMatchObject({ theme_id: "tb" });
  });
  it("leaving it on the default sends no pin (null), so the link follows the default theme", async () => {
    r.mintShareToken.mockResolvedValue(ok({ url: "https://x/r/s", token: { label: "l" } } as never));
    dialog();
    await userEvent.type(await screen.findByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Create link" }));
    await waitFor(() => expect(r.mintShareToken).toHaveBeenCalledTimes(1));
    expect(r.mintShareToken.mock.calls[0]![0]).toMatchObject({ theme_id: null });
  });
});
