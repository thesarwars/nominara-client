import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgencyThemeAdmin, ApiResult } from "@/lib/api/contract";

/** STORY-097 AC "Style override and email identity": the custom_css and email-footer editors, the API's `dropped` report and `refused` details (scenarios 12, 13). */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ ws: "w1", me: { data: { timezone: "UTC" } }, projects: { data: [] }, ents: { data: { plan_key: "growth", entitlements: {} } } }),
}));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [] }) }));
vi.mock("@/lib/api/settings", () => ({ saveTheme: vi.fn(), uploadThemeAsset: vi.fn() }));
vi.mock("@/lib/api/reports", () => ({ getShareTokenViews: vi.fn(), listSchedules: vi.fn(), listShareTokens: vi.fn(), listThemes: vi.fn(), revokeShareToken: vi.fn() }));
import * as reports from "@/lib/api/reports";
import * as settings from "@/lib/api/settings";
import { WhitelabelSettings } from "@/components/settings/WhitelabelSettings";

const r = vi.mocked(reports);
const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null, pagination: { cursor_next: null, has_more: false, limit: 1 } }) as ApiResult<T>;
const fail = (status: number, code: string, message: string, details?: unknown): ApiResult<never> => ({ ok: false, status, error: { code, message, request_id: "r", details }, wallet: null }) as unknown as ApiResult<never>;
const theme = (over: Partial<AgencyThemeAdmin> = {}): AgencyThemeAdmin => ({
  theme_id: "t1", name: "Agency", is_default: true, color_primary: null, color_accent: null, color_bg: "#ffffff", color_fg: "#0f172a", font_family: "Inter", logo_url: null,
  hide_nominara_brand: false, email_from_name: null, email_reply_to: null, custom_css: null, email_footer_html: null, logo_dark_url: null, favicon_url: null, ...over,
}) as AgencyThemeAdmin;
const saved = (over: Partial<AgencyThemeAdmin> = {}, dropped: { custom_css: { construct: string; reason: string; kind: "property" | "value" | "selector" | "at_rule" | "rule" }[]; email_footer_html: { construct: string; reason: string }[] } = { custom_css: [], email_footer_html: [] }) => ok({ ...theme(over), dropped });

beforeEach(() => {
  vi.resetAllMocks();
  r.listSchedules.mockResolvedValue(ok([]));
  r.listShareTokens.mockResolvedValue(ok([]));
  r.listThemes.mockResolvedValue(ok([theme()]));
});
afterEach(cleanup);
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WhitelabelSettings />
    </QueryClientProvider>,
  );
// userEvent.type treats { and [ as key descriptors; paste is the honest way to enter CSS.
async function enter(label: string, text: string) {
  const box = await screen.findByLabelText(label);
  await userEvent.click(box);
  await userEvent.paste(text);
}

describe("STORY-097 s12 · custom CSS editor", () => {
  it("sends the typed CSS and reports back everything the API dropped: what, why and the kind", async () => {
    s.saveTheme.mockResolvedValue(saved({ custom_css: ".nm-card { padding: 12px; }" }, { custom_css: [{ construct: "display", reason: "property is not on the allow-list", kind: "property" }, { construct: ".sidebar", reason: "selector is not a design-system class", kind: "selector" }], email_footer_html: [] }));
    mount();
    await enter("Custom CSS", ".nm-card { padding: 12px; } .sidebar { display: none }");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "t1", custom_css: ".nm-card { padding: 12px; } .sidebar { display: none }" }));
    const report = await screen.findByRole("region", { name: /left out of your custom css/i });
    expect(within(report).getByText(/display/)).toBeInTheDocument();
    expect(within(report).getByText(/property is not on the allow-list/)).toBeInTheDocument();
    expect(within(report).getByText(/\.sidebar/)).toBeInTheDocument();
    expect(within(report).getAllByRole("listitem")).toHaveLength(2);
  });

  it("S13 · a refused save names every refused construct, says nothing was saved, and keeps the typed text for editing", async () => {
    s.saveTheme.mockResolvedValue(fail(400, "validation_failed", "The style override was refused", { issues: [], refused: [{ construct: "url()", message: "external references are not allowed" }, { construct: "position: fixed", message: "fixed positioning is not allowed" }] }));
    mount();
    await enter("Custom CSS", ".nm-card { background: url(x); position: fixed; }");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/nothing was saved/i);
    expect(alert.textContent).toMatch(/url\(\).*external references/);
    expect(alert.textContent).toMatch(/position: fixed.*fixed positioning/);
    expect((screen.getByLabelText("Custom CSS") as HTMLTextAreaElement).value).toBe(".nm-card { background: url(x); position: fixed; }");
    expect(screen.queryByRole("region", { name: /left out/i })).toBeNull();
  });

  it("a refusal for contrast carries its measured ratio in the message the API wrote", async () => {
    s.saveTheme.mockResolvedValue(fail(400, "validation_failed", "rule .nm-card fails", { issues: [], refused: [{ construct: "contrast", message: ".nm-card text on background is 2.10:1; it needs 4.5:1" }] }));
    mount();
    await enter("Custom CSS", ".nm-card { color: var(--nm-color-bg); }");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/2\.10:1/);
  });

  it("says plainly when nothing was dropped, and lists the design-system classes it accepts", async () => {
    s.saveTheme.mockResolvedValue(saved({ custom_css: ".nm-card { padding: 4px; }" }));
    mount();
    expect(await screen.findByText(/\.nm-card/)).toBeInTheDocument();
    for (const c of ["nm-kpi", "nm-heading", "nm-table", "nm-button", "nm-badge", "nm-nav", "nm-chart"]) expect(screen.getByText(new RegExp(c))).toBeInTheDocument();
    await enter("Custom CSS", ".nm-card { padding: 4px; }");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    expect(await screen.findByText(/nothing was left out/i)).toBeInTheDocument();
  });

  it("shows the stored (sanitised) CSS and clearing the box sends null", async () => {
    r.listThemes.mockResolvedValue(ok([theme({ custom_css: ".nm-card { padding: 4px; }" })]));
    s.saveTheme.mockResolvedValue(saved());
    mount();
    const box = (await screen.findByLabelText("Custom CSS")) as HTMLTextAreaElement;
    expect(box.value).toBe(".nm-card { padding: 4px; }");
    await userEvent.clear(box);
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "t1", custom_css: null }));
  });
});

describe("STORY-097 · email footer editor", () => {
  it("sends the footer, reports what the sanitiser removed, and clearing sends null", async () => {
    s.saveTheme.mockResolvedValue(saved({ email_footer_html: "<p>Apex</p>" }, { custom_css: [], email_footer_html: [{ construct: "<script>", reason: "tag is not allowed" }] }));
    r.listThemes.mockResolvedValueOnce(ok([theme()])).mockResolvedValue(ok([theme({ email_footer_html: "<p>Apex</p>" })]));
    mount();
    await enter("Email footer", "<p>Apex</p><script>x</script>");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenCalledWith({ theme_id: "t1", email_footer_html: "<p>Apex</p><script>x</script>" }));
    const report = await screen.findByRole("region", { name: /removed from your email footer/i });
    expect(within(report).getByText(/<script>/)).toBeInTheDocument();
    expect(within(report).getByText(/tag is not allowed/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Email footer"));
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(s.saveTheme).toHaveBeenLastCalledWith({ theme_id: "t1", email_footer_html: null }));
  });

  it("a refused footer names the construct; the footer is never rendered as HTML in the editor", async () => {
    s.saveTheme.mockResolvedValue(fail(400, "validation_failed", "The email footer was refused", { issues: [], refused: [{ construct: "size", message: "the footer is over 2000 characters" }] }));
    r.listThemes.mockResolvedValue(ok([theme({ email_footer_html: "<p>Hi <b>there</b></p>" })]));
    mount();
    const box = (await screen.findByLabelText("Email footer")) as HTMLTextAreaElement;
    expect(box.value).toBe("<p>Hi <b>there</b></p>");
    expect(document.querySelector("b")).toBeNull();
    await userEvent.type(box, "x");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/size.*2000 characters/);
  });

  it("the footer is bounded to the API's 2,000 characters and the CSS to 20,000", async () => {
    mount();
    expect((await screen.findByLabelText("Email footer")).getAttribute("maxlength")).toBe("2000");
    expect(screen.getByLabelText("Custom CSS").getAttribute("maxlength")).toBe("20000");
  });
});
