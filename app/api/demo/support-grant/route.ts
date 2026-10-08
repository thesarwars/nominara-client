/**
 * DEMO ONLY — stands in for the ops CLI (`support:grant`) so e2e can put an active support grant on
 * the signed-in demo workspace (STORY-096 scenario 8). 404 outside demo mode: the real product has no
 * HTTP route that creates a grant.
 */
import { DATA_SOURCE } from "@/lib/api/transport";
import { demoSession } from "@/lib/demo/backend";
import { grantSupportAccess } from "@/lib/demo/support";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (DATA_SOURCE !== "demo") return new Response(null, { status: 404 });
  const session = demoSession(req.headers.get("cookie"));
  if (!session?.workspaceId) return new Response(null, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Parameters<typeof grantSupportAccess>[1];
  grantSupportAccess(session.workspaceId, body);
  return new Response(null, { status: 204 });
}
