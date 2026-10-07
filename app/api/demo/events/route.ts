/**
 * DEMO ONLY — realtime events as Server-Sent Events, standing in for the socket.io gateway (/rt)
 * when NEXT_PUBLIC_NOMINARA_DATA=demo. Same event names and payloads (api-specification §11). 404 otherwise.
 */
import { DATA_SOURCE } from "@/lib/api/transport";
import { demoSession } from "@/lib/demo/backend";
import { subscribe } from "@/lib/demo/state";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (DATA_SOURCE !== "demo") return new Response(null, { status: 404 });
  const session = demoSession(req.headers.get("cookie"));
  if (!session?.workspaceId) return new Response(null, { status: 401 });
  const enc = new TextEncoder();
  let off: (() => void) | null = null;
  let ping: ReturnType<typeof setInterval> | null = null;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(enc.encode(": connected\n\n"));
      off = subscribe(session.workspaceId!, (e) => controller.enqueue(enc.encode(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`)));
      ping = setInterval(() => controller.enqueue(enc.encode(": ping\n\n")), 15000);
    },
    cancel() {
      off?.();
      if (ping) clearInterval(ping);
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" } });
}
