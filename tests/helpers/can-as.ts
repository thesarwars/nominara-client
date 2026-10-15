import type { Permission } from "@nominara/client";
import { evaluate } from "@/lib/permissions/can";

/**
 * A stand-in for `useCan` that answers from the REAL permission matrix for a fixed role (and project scope),
 * so a component test can pick who is looking without standing up the workspaces and members endpoints.
 * Usage: vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
 */
export const canAs = (role: string | undefined, scope: readonly string[] | null | undefined = null, live?: () => string | undefined) => ({
  useCan: (permission: Permission, opts: { projectId?: string | null } = {}) => evaluate(live ? live() : role, scope, permission, opts.projectId),
});
