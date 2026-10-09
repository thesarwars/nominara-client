/**
 * Single-flight session refresh. nominara-api rotates the refresh token on every /auth/refresh and
 * treats a REUSED token as theft (the whole session is revoked). So concurrent requests that all
 * find the access cookie expired must share ONE upstream call: callers are keyed by the refresh
 * token they hold, and a settled result is kept for a short grace window so a request that arrives
 * just after the winner finished still gets the rotated cookies instead of replaying the old token.
 *
 * Pure module (no next/headers): used by proxy.ts, the auth proxy route and the server transport.
 */
export const ACCESS_COOKIE = "__Host-nominara-access";
export const REFRESH_COOKIE = "__Host-nominara-refresh";

export interface IssuedCookie {
  name: string;
  value: string;
  maxAge?: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: "lax" | "strict" | "none";
  path: string;
  /** The raw Set-Cookie line, for relaying verbatim. */
  raw: string;
}

export type RefreshResult = { ok: true; cookies: IssuedCookie[] } | { ok: false; status: number };

const GRACE_MS = 10_000;
// The proxy, route handlers and server actions can each get their own copy of this module; the flight
// table lives on globalThis so they still share one call per refresh token.
const FLIGHTS = Symbol.for("nominara.session.refresh.flights");
const flights: Map<string, Promise<RefreshResult>> = ((globalThis as Record<symbol, unknown>)[FLIGHTS] ??= new Map()) as Map<string, Promise<RefreshResult>>;

/**
 * Set-Cookie line that really removes a `__Host-` cookie. The prefix requires Secure and Path=/ on
 * every write, including an expiring one; without Secure the browser drops the header and the stale
 * cookie survives.
 */
export function expiredCookie(name: string): string {
  return `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

export function parseSetCookie(raw: string): IssuedCookie {
  const [pair = "", ...attrs] = raw.split(";").map((s) => s.trim());
  const eq = pair.indexOf("=");
  const cookie: IssuedCookie = { name: pair.slice(0, eq), value: pair.slice(eq + 1), httpOnly: false, secure: false, path: "/", raw };
  for (const a of attrs) {
    const [k = "", v = ""] = a.split("=");
    switch (k.toLowerCase()) {
      case "max-age":
        cookie.maxAge = Number(v);
        break;
      case "httponly":
        cookie.httpOnly = true;
        break;
      case "secure":
        cookie.secure = true;
        break;
      case "path":
        cookie.path = v || "/";
        break;
      case "samesite":
        cookie.sameSite = v.toLowerCase() as IssuedCookie["sameSite"];
        break;
    }
  }
  return cookie;
}

async function callRefresh(refreshToken: string, send: (req: Request) => Promise<Response>, url: string): Promise<RefreshResult> {
  try {
    const res = await send(new Request(url, { method: "POST", headers: { cookie: `${REFRESH_COOKIE}=${refreshToken}` } }));
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, cookies: res.headers.getSetCookie().map(parseSetCookie) };
  } catch {
    return { ok: false, status: 503 };
  }
}

export function refreshSession(refreshToken: string, send: (req: Request) => Promise<Response>, url: string): Promise<RefreshResult> {
  const existing = flights.get(refreshToken);
  if (existing) return existing;
  const flight = callRefresh(refreshToken, send, url);
  flights.set(refreshToken, flight);
  void flight.then(() => setTimeout(() => flights.delete(refreshToken), GRACE_MS).unref?.());
  return flight;
}

/** Test seam: forget settled flights. */
export function resetRefreshFlights(): void {
  flights.clear();
}

/** Merge rotated cookies into a Cookie request header. */
export function mergeCookieHeader(header: string, issued: IssuedCookie[]): string {
  const map = new Map<string, string>();
  for (const part of header.split(";")) {
    const p = part.trim();
    if (!p) continue;
    const i = p.indexOf("=");
    map.set(p.slice(0, i), p.slice(i + 1));
  }
  for (const c of issued) map.set(c.name, c.value);
  return [...map].map(([k, v]) => `${k}=${v}`).join("; ");
}
