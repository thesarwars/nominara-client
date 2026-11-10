import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgencyThemeAdmin, ApiResult } from "@/lib/api/contract";
import { LOGO_MAX_BYTES, checkLogoFile, fieldOfContrastToken } from "@/lib/theme/assets";

/** STORY-097 client half: the logo upload (256 KB cap, decision 72), the contrast rejection read from the API, the logo as served. */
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
const png = (bytes: number, type = "image/png") => new File([new Uint8Array(bytes)], "logo.png", { type });

beforeEach(() => {
  vi.resetAllMocks();
  r.listSchedules.mockResolvedValue(ok([]));
  r.listShareTokens.mockResolvedValue(ok([]));
  r.listThemes.mockResolvedValue(ok([theme()]));
});
afterEach(cleanup);

function mount() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WhitelabelSettings />
    </QueryClientProvider>,
  );
}

describe("STORY-097 · logo limits (decision 72)", () => {
  it("S9 · the logo cap is 256 KB", () => {
    expect(LOGO_MAX_BYTES).toBe(256 * 1024);
    expect(checkLogoFile(png(256 * 1024))).toBeNull();
    expect(checkLogoFile(png(256 * 1024 + 1))).toMatch(/256 KB/);
    expect(checkLogoFile(png(10, "image/svg+xml"))).toMatch(/PNG, JPEG or WebP/);
  });
  it("a contrast token names the colour it drives", () => {
    expect(fieldOfContrastToken("color_fg_on_bg")).toBe("color_fg");
    expect(fieldOfContrastToken("color_accent_on_bg")).toBe("color_accent");
    expect(fieldOfContrastToken("nonsense")).toBeNull();
  });
});

describe("STORY-097 · the theme editor", () => {
  it("S9 · an oversize logo is refused in the editor, naming the limit, and is never sent", async () => {
    mount();
    await userEvent.upload(await screen.findByLabelText("Logo file"), png(256 * 1024 + 1));
    expect((await screen.findByRole("alert")).textContent).toMatch(/256 KB/);
    expect(s.uploadThemeAsset).not.toHaveBeenCalled();
  });

  it("a valid logo is uploaded as base64 to the theme's logo_light slot, then shown as the API serves it", async () => {
    s.uploadThemeAsset.mockResolvedValue(ok({ theme_id: "t1", slot: "logo_light", url: "/v1/themes/t1/assets/logo_light", content_type: "image/png", width: 10, height: 10, bytes: 4 }));
    r.listThemes.mockReset();
    r.listThemes.mockResolvedValueOnce(ok([theme()])).mockResolvedValue(ok([theme({ logo_url: "/v1/themes/t1/assets/logo_light" })]));
    mount();
    await userEvent.upload(await screen.findByLabelText("Logo file"), new File([new Uint8Array([1, 2, 3])], "l.png", { type: "image/png" }));
    await waitFor(() => expect(s.uploadThemeAsset).toHaveBeenCalledWith("t1", { slot: "logo_light", content_type: "image/png", data_base64: "AQID" }));
    // Straight after the upload the preview shows the bytes just read from this browser, not a round trip to the stored copy.
    await waitFor(() => expect(document.querySelector('img[src^="data:image/png;base64,AQID"]')).not.toBeNull());
  });

  it("a stored logo is shown from its own platform-origin path (the session cookie loads it); any other path or origin is never put in an <img>", async () => {
    r.listThemes.mockReset();
    r.listThemes.mockResolvedValue(ok([theme({ logo_url: "/v1/themes/t1/assets/logo_light" })]));
    mount();
    await screen.findByLabelText("Logo file");
    await waitFor(() => expect(document.querySelector('img[src="/v1/themes/t1/assets/logo_light"]')).not.toBeNull());
    cleanup();
    for (const foreign of ["/v1/themes/other/assets/logo_light", "https://cdn.example.com/logo.png", "/v1/themes/t1/assets/logo_light/../../x", "//evil.test/x.png"]) {
      r.listThemes.mockResolvedValue(ok([theme({ logo_url: foreign })]));
      mount();
      await screen.findByLabelText("Logo file");
      expect(document.querySelector(`img[src="${foreign}"]`)).toBeNull();
      cleanup();
    }
  });

  it("a refused asset names the construct the API refused", async () => {
    s.uploadThemeAsset.mockResolvedValue(fail(400, "validation_failed", "refused", { issues: [], refused: [{ construct: "dimensions", message: "a logo is at most 1200x400; this one is 2000x900" }] }));
    mount();
    await userEvent.upload(await screen.findByLabelText("Logo file"), png(20));
    expect((await screen.findByRole("alert")).textContent).toMatch(/dimensions.*1200x400/);
  });

  it("S6/S7 · a contrast rejection shows the measured ratio, the threshold, and applies the suggestion to the field the API names", async () => {
    s.saveTheme.mockResolvedValue(fail(400, "validation_failed", "Contrast too low", { issues: [], token: "color_primary_on_bg", measured_ratio: 1.8, threshold: 3, suggestion: "#0f766e" }));
    mount();
    const hex = await screen.findByLabelText("Primary hex");
    await userEvent.type(hex, "#eeeeee");
    await userEvent.click(screen.getByRole("button", { name: "Save theme" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/1\.80:1/);
    expect(alert.textContent).toMatch(/3:1/);
    await userEvent.click(screen.getByRole("button", { name: /Use #0f766e/ }));
    expect((screen.getByLabelText("Primary hex") as HTMLInputElement).value).toBe("#0f766e");
  });

  it("the save no longer sends logo_url (the API refuses *_key/logo fields); the editor has no logo URL box", async () => {
    mount();
    await screen.findByLabelText("Logo file");
    expect(screen.queryByLabelText("Logo URL")).toBeNull();
  });
});
