/**
 * The SSE relay for capture-backed tools (api-specification §9). Streaming cannot go through a
 * server action, so this handler forwards the browser's cookies server-to-server — exactly like the
 * auth proxy — and pipes the event stream back unbuffered. It reaches only the Visibility Scan stream (Prompt Research Run is a 202 the typed client serves; the result is polled).
 */
import { forwardedHeaders, upstream, upstreamUrl } from "@/lib/api/transport";

export const dynamic = "force-dynamic";

const TARGETS: Record<string, string> = {
  "visibility-scan": "/v1/tools/visibility-scan",
};

export async function POST(req: Request, ctx: { params: Promise<{ tool: string }> }) {
  const target = TARGETS[(await ctx.params).tool];
  if (!target) return new Response(null, { status: 404 });
  const headers = new Headers(await forwardedHeaders());
  headers.set("content-type", "application/json");
  headers.set("accept", "text/event-stream");
  for (const h of ["x-nominara-confirmed-credits", "idempotency-key"]) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const res = await upstream(new Request(upstreamUrl(target), { method: "POST", headers, body: await req.text() }));
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json", "cache-control": "no-cache, no-transform" },
  });
}
