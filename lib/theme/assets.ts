/**
 * STORY-097 · decision 72: what the editor checks BEFORE sending a logo. The API re-checks the bytes (size, type, dimensions) and is
 * the authority; this only spares a round trip and names the limit. Mirrors api `src/lib/theme/asset-limits.ts`.
 */
export const LOGO_MAX_BYTES = 256 * 1024;
export const THEME_ASSET_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ThemeAssetType = (typeof THEME_ASSET_TYPES)[number];

export const isThemeAssetType = (t: string): t is ThemeAssetType => (THEME_ASSET_TYPES as readonly string[]).includes(t);

/** The refusal sentence for a logo the editor will not send, or null when it may be sent. */
export function checkLogoFile(file: { size: number; type: string }): string | null {
  if (!isThemeAssetType(file.type)) return "A logo must be a PNG, JPEG or WebP image.";
  if (file.size === 0) return "The file is empty.";
  if (file.size > LOGO_MAX_BYTES) return `The logo is ${Math.ceil(file.size / 1024)} KB; the limit is ${LOGO_MAX_BYTES / 1024} KB.`;
  return null;
}

export type ThemeColourField = "color_primary" | "color_accent" | "color_bg" | "color_fg";
const TOKEN_FIELD: Record<string, ThemeColourField> = { color_fg_on_bg: "color_fg", color_primary_on_bg: "color_primary", color_accent_on_bg: "color_accent" };

/** The colour a contrast token names (`color_fg_on_bg` drives `color_fg`), or null for a token this client does not know. */
export const fieldOfContrastToken = (token: string): ThemeColourField | null => TOKEN_FIELD[token] ?? null;

/** Standard base64 of a file's bytes, as the upload body wants it. */
export async function fileToBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * STORY-099 · decision 71(a): the portal serves the agency logo as an enveloped `data:` URL, and its CSP allows `img-src data:` and
 * nothing else. So the only thing the portal will put in an <img> is a base64 data URL of a type the upload accepts (no SVG: it is not
 * in THEME_ASSET_TYPES, and a vector is not a raster the 256 KB cap was sized for). Anything else is not requested at all.
 */
export function portalLogoSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^data:(image\/[a-z]+);base64,[A-Za-z0-9+/]+={0,2}$/.exec(url);
  return m && isThemeAssetType(m[1]!) ? url : null;
}

/**
 * The editor's own <img> source for a stored asset: a `data:` URL it just read from the file, or the platform-origin path the API names
 * for THIS theme and THIS slot (`GET /v1/themes/{id}/assets/{slot}` answers the image bytes with the session cookie). Nothing else is ever
 * put in an <img>: not another theme's path, not another origin, not a path with anything after the slot but a cache-busting `?v=`.
 */
export function editorLogoSrc(url: string | null | undefined, themeId: string, slot: ThemeSlot): string | null {
  if (!url) return null;
  if (portalLogoSrc(url)) return url;
  return url === themeAssetPath(themeId, slot) || new RegExp(`^${themeAssetPath(themeId, slot).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\?v=\\d+$`).test(url) ? url : null;
}

export type ThemeSlot = "logo_light" | "logo_dark" | "favicon";
export const themeAssetPath = (themeId: string, slot: ThemeSlot) => `/v1/themes/${themeId}/assets/${slot}`;
