"use client";

import { useQuery } from "@tanstack/react-query";
import type { Permission } from "@nominara/client";
import { unwrap } from "@/lib/api/errors";
import { listMembers } from "@/lib/api/workspaces";
import { qk } from "@/lib/query/keys";
import { useWorkspaces } from "@/lib/session";
import { useShell } from "@/components/shell/useShell";
import { accessOf, evaluate, type Can } from "./can";

/**
 * `useCan("billing:write")` → { allowed, reason, stepUp, pending }. The role is the live one from
 * GET /v1/workspaces; the project scope is the caller's own row of GET /v1/workspaces/{id}/members
 * (workspace:read, every role), fetched only when the matrix makes this permission scoped for the
 * role and a project is named. Shares the members cache with Team settings.
 */
export function useCan(permission: Permission, opts: { projectId?: string | null } = {}): Can {
  const { ws, me } = useShell();
  const workspaces = useWorkspaces();
  const role = workspaces.data?.find((w) => w.workspace_id === ws)?.role;
  const needScope = !!opts.projectId && accessOf(role, permission) === "scoped";
  const meId = me.data?.user?.user_id;
  const members = useQuery({ queryKey: qk.members(ws ?? ""), queryFn: async () => unwrap(await listMembers(ws!)), enabled: needScope && !!ws });
  const mine = members.data?.find((m) => m.user_id === meId);
  // A members list that loaded without the caller's row has no scope to show: stay pending rather than guess "all projects".
  const scope = mine ? mine.project_scope : undefined;
  return evaluate(role, scope, permission, opts.projectId);
}
