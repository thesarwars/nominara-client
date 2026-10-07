import { NextResponse, type NextRequest } from "next/server";

/**
 * Portal build only: every page is private and never indexed (FR-AGY-01q). There is nothing else
 * to guard — the portal build contains no other route.
 */
export default function proxy(_req: NextRequest) {
  const res = NextResponse.next();
  res.headers.set("x-robots-tag", "noindex, nofollow");
  res.headers.set("cache-control", "private, no-store");
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
