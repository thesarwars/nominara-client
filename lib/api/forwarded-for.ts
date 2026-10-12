/**
 * STORY-148 — relaying the caller's address chain to nominara-api.
 *
 * The browser never reaches the API (`__Host-` cookies, no CORS): every call is a server-to-server hop from this
 * app, so the API's `request.ip` is this app's address for every caller unless the chain is relayed. That
 * collapses every per-IP rate-limit bucket onto one key and writes one `actorIp` into every audit row.
 *
 * RELAYED, NEVER INVENTED, NEVER APPENDED. The chain that arrived is passed on verbatim; nothing is sent when
 * nothing arrived. This app adds no entry of its own: the API's `TRUST_PROXY_HOPS` counts only hops that APPEND
 * to X-Forwarded-For, and a relaying hop is already accounted for by the socket peer. Appending here would
 * make the correct hop count wrong. Whether any of it is believed is the API's decision (hop count), never ours:
 * with `TRUST_PROXY_HOPS` unset the API ignores the header entirely.
 *
 * Pure module (no next/headers): shared by proxy.ts, route handlers and the server transport.
 * `check:forwarded-for` (lib/build/check-forwarded-for.ts) fails the gate when a server-side call site forgets it.
 */
export const FORWARDED_FOR_HEADER = "x-forwarded-for";

/** The chain to relay, or null when nothing (or only whitespace) arrived. */
export function relayableChain(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

/** Wraps a sender so every request it sends carries `chain`; a no-op when there is none. */
export function relayForwardedFor(send: (req: Request) => Promise<Response>, chain: string | null): (req: Request) => Promise<Response> {
  if (!chain) return send;
  return (req) => {
    const headers = new Headers(req.headers);
    headers.set(FORWARDED_FOR_HEADER, chain);
    return send(new Request(req, { headers }));
  };
}
