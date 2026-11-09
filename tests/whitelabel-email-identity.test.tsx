import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgencyThemeAdmin, ApiResult } from "@/lib/api/contract";

/** STORY-100 AC10: the agency sets the email display name and Reply-To in the theme editor (owner decision 6). */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ ws: "w1", me: { data: { timezone: "UTC" } }, projects: { data: [] }, ents: { data: { plan_key: "growth", entitlements: {} } } }),
}));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [] }) }));
vi.mock("@/lib/api/settings", () => ({ saveTheme: vi.fn() }));
vi.mock("@/lib/api/reports", () => ({ getShareTokenViews: vi.fn(), listSchedules: vi.fn(), listShareTokens: vi.fn(), listThemes: vi.fn(), revokeShareToken: vi.fn() }));
import * as reports from "@/lib/api/reports";
import * as settings from "@/lib/api/settings";
import { WhitelabelSettings } from "@/components/settings/WhitelabelSettings";

const r = vi.mocked(reports);
const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null, pagination: { cursor_next: null, has_more: false, limit: 1 } }) as ApiResult<T>;
const theme = (over: Partial<AgencyThemeAdmin> = {}): AgencyThemeAdmin => ({
  theme_id: "t1", name: "Agency", is_default: true, color_primary: null, color_accent: null, color_bg: null, color_fg: null, font_family: null, logo_url: null,
  hide_nominara_brand: false, email_from_name: "Acme Agency", email_reply_to: "hello@acme.test", ...over,
}) as AgencyThemeAdmin;

beforeEach(() => {
  vi.resetAllMocks();
  r.listSchedules.mockResolvedValue(ok([]));
  r.listShareTokens.mockResolvedValue(ok([]));
});
afterEach(cleanup);

function mount() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WhitelabelSettings />
    </QueryClientProvider>,
  );
}

describe("STORY-100 AC10 FE: the theme editor holds the email identity", () => {
  it("shows the stored display name and Reply-To", async () => {
    r.listThemes.mockResolvedValue(ok([theme()]));
    mount();
    expect((await screen.findByLabelText("Email sender name")) as HTMLInputElement).toHaveProperty("value", "Acme Agency");
    expect(screen.getByLabelText("Email reply-to")).toHaveProperty("value", "hello@acme.test");
  });

  it("an untouched field is OMITTED from the save, an edited one is sent", async () => {
    r.listThemes.mockResolvedValue(ok([theme()]));
    s.saveTheme.mockResolvedValue(ok({ ...theme({ email_from_name: "New Name" }), dropped: { custom_css: [], email_footer_html: [] } }));
    mount();
    const name = await screen.findByLabelText("Email sender name");
    await userEvent.clear(name);
    await userEvent.type(name, "New Name");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledTimes(1));
    expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "t1", email_from_name: "New Name" });
  });

  it("clearing a field sends null (clear), not an empty string", async () => {
    r.listThemes.mockResolvedValue(ok([theme()]));
    s.saveTheme.mockResolvedValue(ok({ ...theme({ email_reply_to: null }), dropped: { custom_css: [], email_footer_html: [] } }));
    mount();
    await userEvent.clear(await screen.findByLabelText("Email reply-to"));
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledTimes(1));
    expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "t1", email_reply_to: null });
  });

  it("a pasted Reply-To with surrounding spaces is sent trimmed (the server does not trim an email)", async () => {
    r.listThemes.mockResolvedValue(ok([theme()]));
    s.saveTheme.mockResolvedValue(ok({ ...theme({ email_reply_to: "x@y.test" }), dropped: { custom_css: [], email_footer_html: [] } }));
    mount();
    const reply = await screen.findByLabelText("Email reply-to");
    await userEvent.clear(reply);
    await userEvent.click(reply);
    await userEvent.paste("  x@y.test  ");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledTimes(1));
    expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "t1", email_reply_to: "x@y.test" });
  });

  it("the server's validation message is shown, not swallowed", async () => {
    r.listThemes.mockResolvedValue(ok([theme()]));
    s.saveTheme.mockResolvedValue({ ok: false, status: 400, error: { code: "validation_failed", message: "email_reply_to must be a valid email address", request_id: "r" }, wallet: null } as unknown as ApiResult<never>);
    mount();
    const reply = await screen.findByLabelText("Email reply-to");
    await userEvent.clear(reply);
    await userEvent.type(reply, "x@y.test");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    expect((await screen.findByRole("alert")).textContent).toContain("email_reply_to must be a valid email address");
  });
});
