/**
 * The auth cookie-exchange proxy (project-structure §3). The only other handlers in app/api are the
 * tool SSE relay (app/api/stream) and, in demo mode, the demo event stream.
 * It forwards to nominara-api (or the demo backend) server-to-server and relays every Set-Cookie,
 * so the session cookies are first-party to the app and the API needs no CORS.
 *
 *   /api/auth/<rest>          → /v1/auth/<rest>
 *   /api/auth/switch/<id>     → /v1/workspaces/<id>/switch   (a token is never valid for two tenants)
 *   /api/auth/portal-session  → /v1/portal/session           (the client portal's scoped cookie)
 */
import { forwardedHeaders, upstream, upstreamUrl } from "@/lib/api/transport";

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const target =
    path[0] === "switch" && path[1]
      ? `/v1/workspaces/${encodeURIComponent(path[1])}/switch`
      : path[0] === "portal-session" && path.length === 1
        ? "/v1/portal/session"
        : `/v1/auth/${path.map(encodeURIComponent).join("/")}`;
  const search = new URL(req.url).search;
  const headers = new Headers(await forwardedHeaders());
  const type = req.headers.get("content-type");
  if (type) headers.set("content-type", type);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();

  const res = await upstream(new Request(upstreamUrl(`${target}${search}`), { method: req.method, headers, body }));

  const out = new Headers();
  out.set("content-type", res.headers.get("content-type") ?? "application/json");
  for (const c of res.headers.getSetCookie()) out.append("set-cookie", c);
  return new Response(await res.text(), { status: res.status, headers: out });
}

export const GET = proxy;
export const POST = proxy;
