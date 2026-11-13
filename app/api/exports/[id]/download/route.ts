/**
 * The app-origin door to a report export (STORY-180 AC4). The browser holds the app's session cookie, not the
 * API's host, so it navigates here. This calls GET /v1/exports/{id}/download server-side with the user's auth and
 * the arrived X-Forwarded-For, does NOT follow the API's 302, and hands the Location (a 15-minute presign) back as a 302.
 * 503 `degraded` (the file is missing) and 404 come back as a short message; same refresh-once rule as the auth proxy.
 * In demo mode the demo backend has no object store and answers the bytes, which are passed through.
 */
import { cookies } from "next/headers";
import { REFRESH_COOKIE, mergeCookieHeader, refreshSession } from "@/lib/session/refresh";
import { FORWARDED_FOR_HEADER, relayForwardedFor, relayableChain, relayableUserAgent, USER_AGENT_HEADER } from "@/lib/api/forwarded-for";
import { forwardedHeaders, upstream, upstreamUrl } from "@/lib/api/transport";
import { EXPORT_NOT_SAVED } from "@/components/reports/exportDownload";

export const dynamic = "force-dynamic";

const text = (status: number, body: string, extra: string[] = []) => {
  const h = new Headers({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  for (const c of extra) h.append("set-cookie", c);
  return new Response(body, { status, headers: h });
};

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const url = upstreamUrl(`/v1/exports/${encodeURIComponent(id)}/download`);
  const headers = new Headers(await forwardedHeaders());
  const relayed = relayForwardedFor(upstream, relayableChain(headers.get(FORWARDED_FOR_HEADER)), relayableUserAgent(headers.get(USER_AGENT_HEADER)));
  const send = (h: Headers) => relayed(new Request(url, { method: "GET", headers: h, redirect: "manual" }));

  let res = await send(headers);
  const rotated: string[] = [];
  if (res.status === 401) {
    const refresh = (await cookies()).get(REFRESH_COOKIE)?.value;
    if (!refresh) return text(401, "Sign in again to download this report.");
    const r = await refreshSession(refresh, relayed, upstreamUrl("/v1/auth/refresh"));
    if (!r.ok) return text(r.status === 401 ? 401 : 503, r.status === 401 ? "Sign in again to download this report." : EXPORT_NOT_SAVED);
    headers.set("cookie", mergeCookieHeader(headers.get("cookie") ?? "", r.cookies));
    rotated.push(...r.cookies.map((c) => c.raw));
    res = await send(headers);
  }

  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location");
    if (!location) return text(503, EXPORT_NOT_SAVED, rotated);
    const h = new Headers({ location, "cache-control": "no-store" });
    for (const c of rotated) h.append("set-cookie", c);
    return new Response(null, { status: 302, headers: h });
  }
  if (res.status === 200) {
    const h = new Headers({ "cache-control": "no-store" });
    for (const k of ["content-type", "content-disposition"]) if (res.headers.get(k)) h.set(k, res.headers.get(k)!);
    for (const c of rotated) h.append("set-cookie", c);
    return new Response(res.body, { status: 200, headers: h });
  }
  if (res.status === 404) return text(404, "This report was not found.", rotated);
  if (res.status === 401 || res.status === 403) return text(res.status, res.status === 401 ? "Sign in again to download this report." : "You don't have access to this report.", rotated);
  return text(503, EXPORT_NOT_SAVED, rotated);
}
