import { PERMISSION_MATRIX, type Permission, type Role } from "@nominara/client";

/**
 * The client half of RBAC (STORY-019). Driven only by PERMISSION_MATRIX plus the LIVE role and project
 * scope from the workspace and members responses, never a JWT claim. It exists to disable a control
 * early with its reason; the server stays the authority and answers 403 (`forbidden`,
 * `project_out_of_scope`) regardless. Conditions the matrix does not express (the owner cannot be
 * granted or removed, transfer-recipient rules, tools-only and CSV-only limits) are enforced by the
 * server: `allowed` is never a promise for them, so their refusal codes are still handled.
 */

const ROLE_NAME: Record<Role, string> = { owner: "Owner", admin: "Admin", manager: "Manager", analyst: "Analyst", viewer: "Viewer" };

export const OUT_OF_SCOPE_REASON = "outside your project access";

export interface Can {
  allowed: boolean;
  /** Why a control is disabled. Absent when allowed, and while the answer is still loading. */
  reason?: string;
  /** The server will ask for a fresh step-up; the existing step-up flow handles it. */
  stepUp: boolean;
  /** The role (or the scope a scoped permission needs) has not loaded yet. Disabled, but with nothing to say. */
  pending: boolean;
}

export const isRole = (role: unknown): role is Role => typeof role === "string" && (PERMISSION_MATRIX.roles as readonly string[]).includes(role);

/** "Owner", "Owner or Admin", "Owner, Admin or Manager". The list is the matrix's `granted_to`; no minimum role is inferred. */
export function grantedToText(permission: Permission): string {
  const names = (PERMISSION_MATRIX.granted_to[permission] as readonly Role[]).map((r) => ROLE_NAME[r]);
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

export function accessOf(role: string | undefined, permission: Permission): "allow" | "scoped" | "deny" | null {
  return isRole(role) ? PERMISSION_MATRIX.by_role[role][permission].access : null;
}

/**
 * `scope` is the member's project_scope: null = every project, a list = only those, `undefined` = not loaded.
 * A scoped permission with no `projectId` (a workspace-level control) is allowed: there is nothing to test it against.
 */
export function evaluate(role: string | undefined, scope: readonly string[] | null | undefined, permission: Permission, projectId?: string | null): Can {
  if (role === undefined) return { allowed: false, stepUp: false, pending: true };
  if (!isRole(role)) return { allowed: false, reason: `Requires ${grantedToText(permission)} access`, stepUp: false, pending: false };
  const cell = PERMISSION_MATRIX.by_role[role][permission];
  if (cell.access === "deny") return { allowed: false, reason: `Requires ${grantedToText(permission)} access`, stepUp: false, pending: false };
  const stepUp = cell.step_up;
  if (cell.access === "scoped" && projectId) {
    if (scope === undefined) return { allowed: false, stepUp, pending: true };
    if (scope !== null && !scope.includes(projectId)) return { allowed: false, reason: OUT_OF_SCOPE_REASON, stepUp, pending: false };
  }
  return { allowed: true, stepUp, pending: false };
}
