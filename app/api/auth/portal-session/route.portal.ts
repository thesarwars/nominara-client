/**
 * The portal build's only route handler: mints the scoped portal cookie (and, for the emailed-code step, verifies the code) (integrations-and-sharing §3).
 * In the app build the auth proxy (`app/api/auth/[...path]`) serves the same path.
 */
import { forwardedHeaders, upstream, upstreamUrl } from "@/lib/api/transport";

export async function POST(req: Request) {
  const headers = new Headers(await forwardedHeaders());
  headers.set("content-type", "application/json");
  const body = await req.text();
  // The emailed-code step posts the same path with `code` in the body (STORY-098).
  const codeStep = (() => {
    try {
      return typeof (JSON.parse(body) as { code?: unknown }).code === "string";
    } catch {
      return false;
    }
  })();
  const res = await upstream(new Request(upstreamUrl(codeStep ? "/v1/portal/session/verify" : "/v1/portal/session"), { method: "POST", headers, body }));
  const out = new Headers({ "content-type": res.headers.get("content-type") ?? "application/json", "cache-control": "private, no-store" });
  for (const c of res.headers.getSetCookie()) out.append("set-cookie", c);
  return new Response(await res.text(), { status: res.status, headers: out });
}
