import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgencyThemeAdmin, ApiResult } from "@/lib/api/contract";
import { FAVICON_MAX_BYTES, LOGO_MAX_BYTES, checkAssetDimensions, checkAssetFile } from "@/lib/theme/assets";

/** STORY-097 AC "Assets": favicon and logo_dark slots, the dimension pre-checks (decision 72), and a file input that is styled, not native. */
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
const file = (bytes: number, type = "image/png", name = "x.png") => new File([new Uint8Array(bytes)], name, { type });
const uploaded = (slot: "logo_light" | "logo_dark" | "favicon") => ok({ theme_id: "t1", slot, url: `/v1/themes/t1/assets/${slot}`, content_type: "image/png" as const, width: 10, height: 10, bytes: 4 });
const sizeOf = (width: number, height: number) => vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width, height, close: () => undefined })));

beforeEach(() => {
  vi.resetAllMocks();
  r.listSchedules.mockResolvedValue(ok([]));
  r.listShareTokens.mockResolvedValue(ok([]));
  r.listThemes.mockResolvedValue(ok([theme()]));
  sizeOf(400, 200);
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

describe("STORY-097 · asset limits per slot (decision 72)", () => {
  it("a logo is at most 256 KB and 1200 x 400; a favicon at most 100 KB and square", () => {
    expect(FAVICON_MAX_BYTES).toBe(100 * 1024);
    expect(checkAssetFile("logo_dark", file(LOGO_MAX_BYTES))).toBeNull();
    expect(checkAssetFile("logo_dark", file(LOGO_MAX_BYTES + 1))).toMatch(/256 KB/);
    expect(checkAssetFile("favicon", file(FAVICON_MAX_BYTES))).toBeNull();
    expect(checkAssetFile("favicon", file(FAVICON_MAX_BYTES + 1))).toMatch(/100 KB/);
    expect(checkAssetFile("favicon", file(10, "image/svg+xml"))).toMatch(/PNG, JPEG or WebP/);
    expect(checkAssetDimensions("logo_light", { width: 1200, height: 400 })).toBeNull();
    expect(checkAssetDimensions("logo_light", { width: 1201, height: 400 })).toMatch(/1200 × 400/);
    expect(checkAssetDimensions("logo_dark", { width: 1200, height: 401 })).toMatch(/1200 × 400/);
    expect(checkAssetDimensions("favicon", { width: 64, height: 64 })).toBeNull();
    expect(checkAssetDimensions("favicon", { width: 64, height: 32 })).toMatch(/square/);
  });
});

describe("STORY-097 · the editor's asset slots", () => {
  it("S9 · an oversize logo_dark is refused naming the limit and never sent; one in range goes to the logo_dark slot", async () => {
    mount();
    await userEvent.upload(await screen.findByLabelText("Dark logo file"), file(LOGO_MAX_BYTES + 1));
    expect((await screen.findByRole("alert")).textContent).toMatch(/dark logo.*256 KB/i);
    expect(s.uploadThemeAsset).not.toHaveBeenCalled();
    s.uploadThemeAsset.mockResolvedValue(uploaded("logo_dark"));
    await userEvent.upload(screen.getByLabelText("Dark logo file"), new File([new Uint8Array([1, 2, 3])], "d.png", { type: "image/png" }));
    await waitFor(() => expect(s.uploadThemeAsset).toHaveBeenCalledWith("t1", { slot: "logo_dark", content_type: "image/png", data_base64: "AQID" }));
  });

  it("S9 · a logo wider or taller than 1200 x 400 is refused in the editor, naming the dimensions, and never sent", async () => {
    sizeOf(2000, 900);
    mount();
    await userEvent.upload(await screen.findByLabelText("Logo file"), file(1000));
    expect((await screen.findByRole("alert")).textContent).toMatch(/2000 × 900.*1200 × 400/);
    expect(s.uploadThemeAsset).not.toHaveBeenCalled();
  });

  it("S9 · a favicon that is not square, or over 100 KB, is refused naming why; a square one goes to the favicon slot", async () => {
    sizeOf(64, 32);
    mount();
    await userEvent.upload(await screen.findByLabelText("Favicon file"), file(1000));
    expect((await screen.findByRole("alert")).textContent).toMatch(/square.*64 × 32/);
    await userEvent.upload(screen.getByLabelText("Favicon file"), file(FAVICON_MAX_BYTES + 1));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/100 KB/));
    expect(s.uploadThemeAsset).not.toHaveBeenCalled();
    sizeOf(64, 64);
    s.uploadThemeAsset.mockResolvedValue(uploaded("favicon"));
    await userEvent.upload(screen.getByLabelText("Favicon file"), new File([new Uint8Array([1, 2, 3])], "f.png", { type: "image/png" }));
    await waitFor(() => expect(s.uploadThemeAsset).toHaveBeenCalledWith("t1", { slot: "favicon", content_type: "image/png", data_base64: "AQID" }));
  });

  it("an image the browser cannot decode is refused before upload", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("bad"))));
    mount();
    await userEvent.upload(await screen.findByLabelText("Logo file"), file(100));
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be read as an image/i);
    expect(s.uploadThemeAsset).not.toHaveBeenCalled();
  });

  it("a browser that cannot measure images leaves the check to the API, whose named refusal is shown", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    s.uploadThemeAsset.mockResolvedValue(fail(400, "validation_failed", "refused", { issues: [], refused: [{ construct: "dimensions", message: "a favicon must be square" }] }));
    mount();
    await userEvent.upload(await screen.findByLabelText("Favicon file"), file(100));
    expect((await screen.findByRole("alert")).textContent).toMatch(/dimensions.*square/);
  });

  it("stored favicon and dark logo show from their own slot paths (logo_dark_url / favicon_url) and a missing one says so", async () => {
    r.listThemes.mockResolvedValue(ok([theme({ favicon_url: "/v1/themes/t1/assets/favicon" })]));
    mount();
    await screen.findByLabelText("Favicon file");
    await waitFor(() => expect(document.querySelector('img[src="/v1/themes/t1/assets/favicon"]')).not.toBeNull());
    expect(screen.getByText(/no dark logo uploaded/i)).toBeInTheDocument();
    expect(document.querySelector('img[src*="logo_dark"]')).toBeNull();
  });

  it("the file inputs are styled controls: a visible button and a hidden native input, never the browser's own control", async () => {
    mount();
    for (const name of ["Logo file", "Dark logo file", "Favicon file"]) {
      const input = (await screen.findByLabelText(name)) as HTMLInputElement;
      expect(input.type).toBe("file");
      expect(input.className).toMatch(/sr-only/);
      const label = input.closest("label")!;
      expect(label.className).toMatch(/focus-within:/);
      expect(label.textContent).toMatch(/Choose file|Replace/);
    }
  });
});
