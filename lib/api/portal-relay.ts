/**
 * The portal build's two POST route handlers (the cookie mint and the telemetry beat) relay through this one function, so the
 * X-Forwarded-For relay (STORY-148) lives at a single call site and neither handler can forget it. It forwards the browser's
 * cookies and relays any Set-Cookie; the answer is always private and non-cacheable.
 */
import { forwardedHeaders, upstream, upstreamUrl } from "./transport";

/** The portal's second step posts the same path with the emailed `code` in the body (STORY-098). One rule for both builds' handlers. */
export function isCodeStep(body: string | undefined): boolean {
  try {
    return typeof (JSON.parse(body ?? "") as { code?: unknown }).code === "string";
  } catch {
    return false;
  }
}

export async function relayPortalPost(req: Request, target: (body: string) => string): Promise<Response> {
  const headers = new Headers(await forwardedHeaders());
  headers.set("content-type", "application/json");
  const body = await req.text();
  const res = await upstream(new Request(upstreamUrl(target(body)), { method: "POST", headers, body }));
  const out = new Headers({ "content-type": res.headers.get("content-type") ?? "application/json", "cache-control": "private, no-store" });
  for (const c of res.headers.getSetCookie()) out.append("set-cookie", c);
  return new Response(await res.text(), { status: res.status, headers: out });
}
