/** DEMO ONLY. Workspace membership (api-specification §3 Identity & workspaces). */
import type { MemberRow } from "@/lib/api/pending";
import { json, problem, type Route } from "../http";
import { DAY } from "../random";
import { state } from "../state";

export const workspaceRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/workspaces\/([^/]+)\/members$/,
    (ctx, m) => {
      const ws = state().workspaces.get(m[1]!);
      if (!ws || ws.id !== ctx.workspaceId) return problem(404, "not_found", "Workspace not found.");
      const rows: MemberRow[] = ws.members.map((x, i) => {
        const u = state().users.get(x.userId);
        return {
          id: `mem-${x.userId}`,
          user_id: x.userId,
          role: x.role,
          project_scope: null,
          status: "active",
          joined_at: new Date(ws.createdAt + i * 7 * DAY).toISOString(),
          last_active_at: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(),
          name: u?.name ?? "",
          email: u?.email ?? "",
        };
      });
      return json(rows);
    },
  ],
];
