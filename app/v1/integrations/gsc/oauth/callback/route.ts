/**
 * Where Google sends the browser after consent (redirect_uri = OAUTH_REDIRECT_BASE_URL + /v1/integrations/gsc/oauth/callback, so
 * OAUTH_REDIRECT_BASE_URL must be this app's origin). The binding cookie is first-party to the app, so the callback is made here,
 * server-to-server, with that cookie, and the browser goes back to settings with an outcome instead of the API's JSON.
 */
import { forwardedHeaders, upstream, upstreamUrl } from "@/lib/api/transport";
import { expiredCookie } from "@/lib/session/refresh";

const BINDING = "__Host-nominara-oauth-binding";

export async function GET(req: Request) {
  let outcome: "connected" | "refused" | "unavailable";
  try {
    const res = await upstream(new Request(upstreamUrl(`/v1/integrations/gsc/oauth/callback${new URL(req.url).search}`), { method: "GET", headers: new Headers(await forwardedHeaders()), redirect: "manual" }));
    outcome = res.ok ? "connected" : res.status >= 500 ? "unavailable" : "refused";
  } catch {
    outcome = "unavailable";
  }
  const headers = new Headers({ location: `/settings/integrations?gsc=${outcome}`, "cache-control": "no-store" });
  headers.append("set-cookie", expiredCookie(BINDING));
  return new Response(null, { status: 303, headers });
}
