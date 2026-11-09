import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgencyThemeAdmin, ApiResult } from "@/lib/api/contract";
import { scopeCustomCss } from "@/lib/theme/style";

/** STORY-097 AC "the live preview renders the actual portal component tree with the pending theme, not a mock" (scenario 3). */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ ws: "w1", me: { data: { timezone: "UTC" } }, projects: { data: [] }, ents: { data: { plan_key: "growth", entitlements: {} } } }),
}));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [{ workspace_id: "w1", name: "Apex Agency" }] }) }));
vi.mock("@/lib/api/settings", () => ({ saveTheme: vi.fn(), uploadThemeAsset: vi.fn() }));
vi.mock("@/lib/api/portal", () => ({ getPortalOverview: vi.fn(), getPortalGrowthMap: vi.fn(), getPortalMatrix: vi.fn(), getPortalTasks: vi.fn(), getPortalSources: vi.fn() }));
vi.mock("@/lib/api/reports", () => ({ getShareTokenViews: vi.fn(), listSchedules: vi.fn(), listShareTokens: vi.fn(), listThemes: vi.fn(), revokeShareToken: vi.fn() }));
import * as portalApi from "@/lib/api/portal";
import * as reports from "@/lib/api/reports";
import { WhitelabelSettings } from "@/components/settings/WhitelabelSettings";

const r = vi.mocked(reports);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null, pagination: { cursor_next: null, has_more: false, limit: 1 } }) as ApiResult<T>;
const theme = (over: Partial<AgencyThemeAdmin> = {}): AgencyThemeAdmin => ({
  theme_id: "t1", name: "Agency", is_default: true, color_primary: "#0f766e", color_accent: null, color_bg: "#ffffff", color_fg: "#0f172a", font_family: "Inter", logo_url: null,
  hide_nominara_brand: false, email_from_name: null, email_reply_to: null, custom_css: null, email_footer_html: null, logo_dark_url: null, favicon_url: null, ...over,
}) as AgencyThemeAdmin;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetAllMocks();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  r.listSchedules.mockResolvedValue(ok([]));
  r.listShareTokens.mockResolvedValue(ok([]));
  r.listThemes.mockResolvedValue(ok([theme()]));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WhitelabelSettings />
    </QueryClientProvider>,
  );

describe("STORY-097 s3 · the preview is the portal's own tree", () => {
  it("renders the portal's tab navigation, KPI cards and design-system hooks with the pending colours", async () => {
    mount();
    const preview = await screen.findByLabelText("Portal preview");
    const nav = within(preview).getByRole("navigation");
    for (const tab of ["Overview", "Growth", "By engine", "Sources", "Work done"]) expect(within(nav).getByRole("button", { name: tab })).toBeInTheDocument();
    expect(preview.querySelector("main")).toBeNull(); // the settings page already has the page landmark
    expect(preview.querySelector(".nm-kpi")).not.toBeNull();
    expect(preview.querySelector(".nm-nav")).not.toBeNull();
    expect(preview.querySelector(".nm-heading")).not.toBeNull();
    await userEvent.clear(screen.getByLabelText("Primary hex"));
    await userEvent.type(screen.getByLabelText("Primary hex"), "#b45309");
    const root = preview.querySelector<HTMLElement>("[data-nm-scope]")!;
    expect(root.style.getPropertyValue("--pt-primary")).toBe("#b45309");
    expect(root.style.getPropertyValue("--nm-color-primary")).toBe("var(--pt-primary, var(--n-primary))");
  });

  it("every tab opens and is honestly labelled sample data; nothing is read from the portal API and no telemetry beat is sent", async () => {
    mount();
    const preview = await screen.findByLabelText("Portal preview");
    expect(within(preview).getAllByText(/sample figures/i).length).toBeGreaterThan(0);
    for (const [tab, text] of [["Growth", /visibility over time/i], ["By engine", /visibility by engine/i], ["Sources", /where ai engines look/i], ["Work done", /completed this period/i]] as const) {
      await userEvent.click(within(preview).getByRole("button", { name: tab }));
      expect(await within(preview).findByText(text)).toBeInTheDocument();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    for (const fn of Object.values(vi.mocked(portalApi))) expect(fn).not.toHaveBeenCalled();
  });

  it("the blend in the preview appears beside its per-engine set (honesty rule), never alone", async () => {
    mount();
    const preview = await screen.findByLabelText("Portal preview");
    await waitFor(() => expect(preview.querySelector("[data-blend-withheld]")).toBeNull());
    expect(within(preview).getAllByText(/ChatGPT|Gemini|Perplexity/).length).toBeGreaterThan(0);
  });

  it("a typed CSS draft is never applied to the preview; only the API-sanitised saved value is, and the editor says to save", async () => {
    const sheets: string[] = [];
    class FakeSheet { replaceSync(t: string) { sheets.push(t); } }
    vi.stubGlobal("CSSStyleSheet", FakeSheet);
    Object.defineProperty(document, "adoptedStyleSheets", { value: [], writable: true, configurable: true });
    r.listThemes.mockResolvedValue(ok([theme({ custom_css: ".nm-card { padding: 12px; }" })]));
    mount();
    await screen.findByLabelText("Portal preview");
    await waitFor(() => expect(sheets.some((s) => s.includes(".nm-card"))).toBe(true));
    expect(screen.queryByText(/save to preview your css/i)).toBeNull();
    const box = screen.getByLabelText("Custom CSS");
    await userEvent.clear(box);
    await userEvent.click(box);
    await userEvent.paste("/*{*/}body{display:none}/*}*/ body:has(&) *{display:none} .a{background:image-set(\"https://evil.test/x.png\" 1x)}");
    expect(await screen.findByText(/save to preview your css/i)).toBeInTheDocument();
    expect(sheets.every((s) => !/display:\s*none|evil\.test|image-set/.test(s))).toBe(true);
  });

  it("saved custom CSS is applied scoped to the preview only", async () => {
    const sheets: string[] = [];
    class FakeSheet { replaceSync(t: string) { sheets.push(t); } }
    vi.stubGlobal("CSSStyleSheet", FakeSheet);
    Object.defineProperty(document, "adoptedStyleSheets", { value: [], writable: true, configurable: true });
    r.listThemes.mockResolvedValue(ok([theme({ custom_css: ".nm-card { padding: 12px; }" })]));
    mount();
    await screen.findByLabelText("Portal preview");
    await waitFor(() => expect(sheets.some((s) => s.includes(".nm-card"))).toBe(true));
    const scope = document.querySelector("[data-nm-scope]")!.getAttribute("data-nm-scope")!;
    expect(sheets.find((s) => s.includes(".nm-card"))).toContain(`[data-nm-scope="${scope}"]`);
  });
});

describe("STORY-097 · scopeCustomCss (the preview never lets agency CSS out of its frame)", () => {
  it("nests the rules under the preview's own scope", () => {
    expect(scopeCustomCss(".nm-card { padding: 4px; }", "s1")).toBe('[data-nm-scope="s1"] { .nm-card { padding: 4px; } }');
  });
  it("refuses text that could close the scope early, or pull in anything external", () => {
    for (const bad of [".nm-card { } } body { display: none }", "} body{x:y} .a{", ".nm-card{background:url(x)}", "@import 'x';", ".a{} </style>"]) expect(scopeCustomCss(bad, "s1")).toBeNull();
  });
  it("null and blank mean no override", () => {
    expect(scopeCustomCss(null, "s1")).toBeNull();
    expect(scopeCustomCss("  ", "s1")).toBeNull();
  });
});
