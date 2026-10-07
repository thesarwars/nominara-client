/**
 * The portal build's only route handler: mints the scoped portal cookie (integrations-and-sharing §3).
 * In the app build the auth proxy (`app/api/auth/[...path]`) serves the same path.
 */
import { forwardedHeaders, upstream, upstreamUrl } from "@/lib/api/transport";

export async function POST(req: Request) {
  const headers = new Headers(await forwardedHeaders());
  headers.set("content-type", "application/json");
  const res = await upstream(new Request(upstreamUrl("/v1/portal/session"), { method: "POST", headers, body: await req.text() }));
  const out = new Headers({ "content-type": res.headers.get("content-type") ?? "application/json", "cache-control": "private, no-store" });
  for (const c of res.headers.getSetCookie()) out.append("set-cookie", c);
  return new Response(await res.text(), { status: res.status, headers: out });
}
