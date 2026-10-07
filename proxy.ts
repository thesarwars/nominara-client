import { NextResponse, type NextRequest } from "next/server";

/**
 * Route guard (Next.js 16 proxy). Signed-out visitors go to onboarding step 1. The session cookie
 * is `__Host-nominara-access` from nominara-api, or the demo backend's `nominara_demo`.
 */
const PUBLIC = [/^\/onboarding\/auth/, /^\/sign-(in|up)$/, /^\/api\//, /^\/_next\//, /^\/favicon/, /^\/r\//];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (/^\/r\//.test(pathname)) return noindex(NextResponse.next());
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
