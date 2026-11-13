/**
 * DEMO ONLY — what this server was started from (lib/demo/stamp.ts), so the pixel spec can refuse a stale server or an unpinned clock
 * (STORY-196 AC3). Carries no tenant data and needs no session. 404 outside demo mode.
 */
import { DATA_SOURCE } from "@/lib/api/transport";
import { loadedStamp } from "@/lib/demo/stamp";

export const dynamic = "force-dynamic";

export async function GET() {
  if (DATA_SOURCE !== "demo") return new Response(null, { status: 404 });
  return Response.json(loadedStamp());
}
