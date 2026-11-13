import { NextResponse, type NextRequest } from "next/server";
import { DATA_SOURCE } from "@/lib/env";
import { FORWARDED_FOR_HEADER, relayForwardedFor, relayableChain, relayableUserAgent, USER_AGENT_HEADER } from "@/lib/api/forwarded-for";
import { ACCESS_COOKIE, REFRESH_COOKIE, expiredCookie, mergeCookieHeader, refreshSession } from "@/lib/session/refresh";

/**
 * Route guard (Next.js 16 proxy). Signed-out visitors go to onboarding step 1. The session cookie
 * is `__Host-nominara-access` from nominara-api, or the demo backend's `nominara_demo`.
 */
const PUBLIC = [/^\/onboarding\/auth/, /^\/sign-(in|up)$/, /^\/api\//, /^\/_next\//, /^\/favicon/, /^\/r\//];

/**
 * Silent session refresh (api mode). The access cookie lives 15 minutes; when it has gone and the
 * refresh cookie is present, ONE server-to-server /auth/refresh (single-flight, see
 * lib/session/refresh.ts) rotates both. The rotated cookies go onto the forwarded request, so the
 * page being rendered already sees them, and onto the response, so the browser keeps them.
 */
async function withFreshSession(req: NextRequest): Promise<NextResponse | null> {
  // Public paths never refresh: the redirect target for a rejected refresh is itself public, so refreshing there would redirect again.
  if (DATA_SOURCE !== "api" || req.cookies.has(ACCESS_COOKIE) || PUBLIC.some((r) => r.test(req.nextUrl.pathname))) return null;
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!refresh) return null;
  const base = process.env.NOMINARA_API_URL ?? "http://localhost:4000";
  const result = await refreshSession(refresh, relayForwardedFor(fetch, relayableChain(req.headers.get(FORWARDED_FOR_HEADER)), relayableUserAgent(req.headers.get(USER_AGENT_HEADER))), `${base}/v1/auth/refresh`);
  if (!result.ok) {
    if (result.status !== 401) return null; // API unreachable or degraded: let the page render its error state
    const url = req.nextUrl.clone();
    url.pathname = "/onboarding/auth";
    url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
    const out = NextResponse.redirect(url);
    out.headers.append("set-cookie", expiredCookie(REFRESH_COOKIE));
    return out;
  }
  const headers = new Headers(req.headers);
  headers.set("cookie", mergeCookieHeader(req.headers.get("cookie") ?? "", result.cookies));
  const out = NextResponse.next({ request: { headers } });
  for (const c of result.cookies) out.headers.append("set-cookie", c.raw);
  return out;
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (/^\/r\//.test(pathname)) return noindex(NextResponse.next());
  const refreshed = await withFreshSession(req);
  if (refreshed) return refreshed;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  const signedIn = req.cookies.has("__Host-nominara-access") || req.cookies.has("__Host-nominara-refresh") || req.cookies.has("nominara_demo");
  if (signedIn) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/onboarding/auth";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };

/** Portal pages are private and never indexed (FR-AGY-01q). */
function noindex(res: NextResponse) {
  res.headers.set("x-robots-tag", "noindex, nofollow");
  res.headers.set("cache-control", "private, no-store");
  return res;
}
