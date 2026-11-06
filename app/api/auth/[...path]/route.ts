/**
 * The auth cookie-exchange proxy (project-structure §3). The only other handlers in app/api are the
 * tool SSE relay (app/api/stream) and, in demo mode, the demo event stream.
 * It forwards to nominara-api (or the demo backend) server-to-server and relays every Set-Cookie,
 * so the session cookies are first-party to the app and the API needs no CORS.
 *
 *   /api/auth/<rest>          → /v1/auth/<rest>
 *   /api/auth/switch/<id>     → /v1/workspaces/<id>/switch   (a token is never valid for two tenants)
 *   /api/auth/portal-session  → /v1/portal/session           (the client portal's scoped cookie); a body carrying `code` is the
 *                               emailed-code step and goes to /v1/portal/session/verify
 *   /api/auth/portal-telemetry → /v1/portal/telemetry         (the portal's tab-view beat, STORY-099)
 *   /api/auth/me/passkeys/{options,verify} → /v1/me/passkeys/{options,verify}  (add a passkey, signed in)
 */
import { cookies } from "next/headers";
import { ACCESS_COOKIE, REFRESH_COOKIE, expiredCookie, mergeCookieHeader, refreshSession } from "@/lib/session/refresh";
import { FORWARDED_FOR_HEADER, relayForwardedFor, relayableChain } from "@/lib/api/forwarded-for";
import { DATA_SOURCE, forwardedHeaders, upstream, upstreamUrl } from "@/lib/api/transport";

const CSRF_COOKIE = "__Host-nominara-csrf";

/**
 * Routes that need an access token, reached through a path proxy.ts never refreshes (/api/*). A tab idle past the
 * 15-minute access cookie arrives with none, so these two recover here: refresh once, retry once.
 */
const needsSession = (target: string) => target === "/v1/auth/logout" || /^\/v1\/workspaces\/[^/]+\/switch$/.test(target);

/** The portal's second step posts the same path with the emailed `code` in the body (STORY-098). */
function isCodeStep(body: string | undefined): boolean {
  try {
    return typeof (JSON.parse(body ?? "") as { code?: unknown }).code === "string";
  } catch {
    return false;
  }
}

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  let target =
    path[0] === "switch" && path[1]
      ? `/v1/workspaces/${encodeURIComponent(path[1])}/switch`
      : path[0] === "portal-session" && path.length === 1
        ? "/v1/portal/session"
        : path[0] === "portal-telemetry" && path.length === 1
          ? "/v1/portal/telemetry"
          : path[0] === "me" && path[1] === "passkeys" && (path[2] === "options" || path[2] === "verify") && path.length === 3
          ? `/v1/me/passkeys/${path[2]}`
          : `/v1/auth/${path.map(encodeURIComponent).join("/")}`;
  const search = new URL(req.url).search;
  const headers = new Headers(await forwardedHeaders());
  const type = req.headers.get("content-type");
  if (type) headers.set("content-type", type);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
  if (target === "/v1/portal/session" && isCodeStep(body)) target = "/v1/portal/session/verify";

  const url = upstreamUrl(`${target}${search}`);
  // Refresh is single-flight: a rotated-away token replayed by a second caller would revoke the session.
  const refreshToken = target === "/v1/auth/refresh" ? (await cookies()).get(REFRESH_COOKIE)?.value : undefined;
  if (refreshToken) {
    const r = await refreshSession(refreshToken, relayForwardedFor(upstream, relayableChain(headers.get(FORWARDED_FOR_HEADER))), url);
    const o = new Headers({ "content-type": "application/json" });
    if (!r.ok) return new Response("{}", { status: r.status, headers: o });
    for (const c of r.cookies) o.append("set-cookie", c.raw);
    return new Response("{}", { status: 200, headers: o });
  }
  let res = await upstream(new Request(url, { method: req.method, headers, body }));
  const rotated: string[] = [];
  if (DATA_SOURCE === "api" && needsSession(target) && res.status === 401) {
    const refresh = (await cookies()).get(REFRESH_COOKIE)?.value;
    if (refresh) {
      const r = await refreshSession(refresh, relayForwardedFor(upstream, relayableChain(headers.get(FORWARDED_FOR_HEADER))), upstreamUrl("/v1/auth/refresh"));
      // Refresh unreachable or degraded: that is a failure to report, not proof the session is gone.
      if (!r.ok && r.status !== 401) return new Response("{}", { status: r.status, headers: { "content-type": "application/json" } });
      if (r.ok) {
        headers.set("cookie", mergeCookieHeader(headers.get("cookie") ?? "", r.cookies));
        const csrf = r.cookies.find((c) => c.name === CSRF_COOKIE)?.value;
        if (csrf) headers.set("x-nominara-csrf-token", csrf);
        rotated.push(...r.cookies.map((c) => c.raw));
        res = await upstream(new Request(url, { method: req.method, headers, body }));
      }
    }
    if (res.status === 401) {
      // No refresh cookie, refresh rejected, or still unauthenticated after a refresh: the session is gone. Expire the
      // cookies. Logout has then done its job (200); a switch has not, so its 401 stands and the client goes to sign-in.
      const gone = new Headers({ "content-type": "application/json" });
      for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE]) gone.append("set-cookie", expiredCookie(name));
      return new Response("{}", { status: target === "/v1/auth/logout" ? 200 : 401, headers: gone });
    }
  }

  const out = new Headers();
  out.set("content-type", res.headers.get("content-type") ?? "application/json");
  // Rotated-by-refresh first, the call's own lines after: for a name set twice the browser keeps the later one.
  for (const c of [...rotated, ...res.headers.getSetCookie()]) out.append("set-cookie", c);
  return new Response(await res.text(), { status: res.status, headers: out });
}

export const GET = proxy;
export const POST = proxy;
