/**
 * STORY-097 · decision 72: what the editor checks BEFORE sending a logo. The API re-checks the bytes (size, type, dimensions) and is
 * the authority; this only spares a round trip and names the limit. Mirrors api `src/lib/theme/asset-limits.ts`.
 */
export const LOGO_MAX_BYTES = 256 * 1024;
export const THEME_ASSET_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ThemeAssetType = (typeof THEME_ASSET_TYPES)[number];

export const isThemeAssetType = (t: string): t is ThemeAssetType => (THEME_ASSET_TYPES as readonly string[]).includes(t);

export const FAVICON_MAX_BYTES = 100 * 1024;
export const LOGO_MAX_WIDTH = 1200;
export const LOGO_MAX_HEIGHT = 400;
/** What each slot is called in a sentence a person reads. */
export const SLOT_NAME: Record<ThemeSlot, string> = { logo_light: "logo", logo_dark: "dark logo", favicon: "favicon" };
const maxBytes = (slot: ThemeSlot) => (slot === "favicon" ? FAVICON_MAX_BYTES : LOGO_MAX_BYTES);

/** The refusal sentence for a file the editor will not send to `slot`, or null when it may be sent. Type, emptiness and size. */
export function checkAssetFile(slot: ThemeSlot, file: { size: number; type: string }): string | null {
  const name = SLOT_NAME[slot];
  if (!isThemeAssetType(file.type)) return `A ${name} must be a PNG, JPEG or WebP image.`;
  if (file.size === 0) return "The file is empty.";
  if (file.size > maxBytes(slot)) return `The ${name} is ${Math.ceil(file.size / 1024)} KB; the limit is ${maxBytes(slot) / 1024} KB.`;
  return null;
}

/** Dimensions: a logo is at most 1200 × 400, a favicon is square (decision 72). Null when the image may be sent. */
export function checkAssetDimensions(slot: ThemeSlot, { width, height }: { width: number; height: number }): string | null {
  if (slot === "favicon") return width === height ? null : `A favicon must be square; this one is ${width} × ${height}.`;
  if (width > LOGO_MAX_WIDTH || height > LOGO_MAX_HEIGHT) return `The ${SLOT_NAME[slot]} is ${width} × ${height}; the limit is ${LOGO_MAX_WIDTH} × ${LOGO_MAX_HEIGHT}.`;
  return null;
}

/**
 * The pixel size of a file, read in the browser, or null when this browser cannot measure images (the API re-checks the bytes and is
 * the authority either way). A file that cannot be decoded at all is `"unreadable"`.
 */
export async function readImageSize(file: Blob): Promise<{ width: number; height: number } | "unreadable" | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    const bmp = await createImageBitmap(file);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  } catch {
    return "unreadable";
  }
}

/** The refusal sentence for a logo the editor will not send, or null when it may be sent. */
export const checkLogoFile = (file: { size: number; type: string }): string | null => checkAssetFile("logo_light", file);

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
