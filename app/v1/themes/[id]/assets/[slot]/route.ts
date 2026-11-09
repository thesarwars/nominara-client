/**
 * The app-origin door to a stored theme image (STORY-097: assets are served from the platform's own origin). The editor's <img> carries
 * the app's session cookie, so it asks HERE; this calls GET /v1/themes/{id}/assets/{slot} server-side with that session (refreshing it
 * once if it has lapsed, like every other call) and relays the image bytes. The API answers 200 with the raw bytes of a PNG, JPEG or WebP.
 * Nothing else is ever relayed: an id or slot that is not a plain path segment or a known slot is a 404 without asking the API, and any other content type from upstream
 * is a 502, so this route cannot be made to serve markup from the app's origin.
 */
import { forwardedHeaders, upstreamUrl, upstreamWithRefresh } from "@/lib/api/transport";

export const dynamic = "force-dynamic";

const SLOTS = new Set(["logo_light", "logo_dark", "favicon"]);
// A theme id is a UUID in the API (the demo backend uses short slugs): either way a plain path segment, so nothing can climb out of /v1/themes/.
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; slot: string }> }) {
  const { id, slot } = await ctx.params;
  if (!ID.test(id) || !SLOTS.has(slot)) return text(404, "Not found.");
  const res = await upstreamWithRefresh(new Request(upstreamUrl(`/v1/themes/${id}/assets/${slot}`), { method: "GET", headers: new Headers(await forwardedHeaders()), redirect: "manual" }));
  if (res.status === 404) return text(404, "Not found.");
  if (res.status === 401 || res.status === 403) return text(res.status, res.status === 401 ? "Sign in again." : "You don't have access to this image.");
  if (res.status !== 200) return text(503, "The image is temporarily unavailable.");
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) return text(502, "The image could not be served.");
  // The API's own Content-Security-Policy and Cache-Control (no-store) travel with the bytes; the fallbacks apply only when it sent none.
  const headers: Record<string, string> = { "content-type": type, "x-content-type-options": "nosniff", "cache-control": res.headers.get("cache-control") ?? "private, no-cache" };
  const csp = res.headers.get("content-security-policy");
  if (csp) headers["content-security-policy"] = csp;
  return new Response(res.body, { status: 200, headers });
}
