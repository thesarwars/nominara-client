/**
 * DEMO ONLY — stands in for the API's GET /v1/exports/{id}/download (a 302 to a presign) when
 * NEXT_PUBLIC_NOMINARA_DATA=demo: the browser can reach the app, not the demo backend. 404 otherwise.
 */
import { DATA_SOURCE } from "@/lib/api/transport";
import { demoFetch } from "@/lib/demo/backend";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (DATA_SOURCE !== "demo") return new Response(null, { status: 404 });
  const { id } = await ctx.params;
  const cookie = req.headers.get("cookie");
  return demoFetch(new Request(`http://demo.nominara.internal/v1/exports/${encodeURIComponent(id)}/download`, { headers: cookie ? { cookie } : {} }));
}
