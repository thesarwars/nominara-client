"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { unwrap } from "@/lib/api/errors";
import { clearRecent } from "@/lib/command/recent";
import { clearHeldSentiment } from "@/lib/onboarding/sentiment-choice";
import { listProjects } from "@/lib/api/projects";
import { clearPlanHintCookie } from "@/lib/plans/hint";
import { qk } from "@/lib/query/keys";
import { entNumber, useEntitlements, useMe, useWallet, useWalletSink } from "@/lib/session";

/** Everything the global shell needs, from the documented endpoints. */
export function useShell() {
  const me = useMe();
  const ws = me.data?.active_workspace_id ?? null;
  const ents = useEntitlements(ws);
  const wallet = useWallet(ws);
  const sink = useWalletSink(ws);
  const projects = useQuery({ queryKey: qk.projects(ws ?? ""), queryFn: async () => unwrap(await listProjects(), sink), enabled: !!ws, staleTime: 60_000 });
  const projectsMax = entNumber(ents.data, "projects.max");
  // Zero-project tier = the plan allows none AND the workspace holds none (STORY-145). A downgrade pauses excess projects
  // and keeps them (STORY-077), so `projects.max === 0` alone would hide a matrix that still exists. Null is not zero:
  // a failed entitlements read, and a projects list that has not loaded (or failed), are not proof of an empty workspace.
  const zeroProjectTier = projectsMax === 0 && projects.data !== undefined && projects.data.length === 0;
  // Three states, because "not zero" is also what a cold load looks like. Anything that asks the server a question whose answer
  // differs by tier (action items) waits for "normal": asking while "unknown" can answer "nothing to act on" for a workspace
  // that is about to be shown as having no projects. A failed read settles to "normal" (it is not proof of an empty workspace);
  // the list only matters when the plan allows none.
  const tierKnown = ws !== null && !ents.isPending && (projectsMax !== 0 || !projects.isPending);
  const tier: "unknown" | "zero" | "normal" = !tierKnown ? "unknown" : zeroProjectTier ? "zero" : "normal";
  return { me, ws, ents, wallet, projects, zeroProjectTier, projectsMax, tier };
}

/** Workspace switch: new token, FULL cache reset, socket re-subscribes (ui-ux §2). */
export function useSwitchWorkspace() {
  const qc = useQueryClient();
  const router = useRouter();
  return useCallback(
    async (id: string) => {
      // An unreachable server is a refusal too: never claim a switch the server did not confirm.
      const res = await fetch(`/api/auth/switch/${id}`, { method: "POST" }).catch(() => null);
      if (res?.status === 401) {
        // The proxy refreshes once before answering: a 401 here is a session that no longer exists, not a failed switch.
        qc.clear();
        router.push("/onboarding/auth?mode=sign_in");
        return false;
      }
      if (!res?.ok) return false;
      qc.clear();
      clearHeldSentiment();
      router.push("/");
      router.refresh();
      return true;
    },
    [qc, router],
  );
}

/**
 * Sign out. True only when the server confirmed it: the session cookies are cleared by the logout response the
 * proxy relays, so a failed call leaves them (and a valid refresh token) in place. In that case nothing is
 * cleared and nobody is navigated away; the caller says so, rather than claiming a sign-out that did not happen.
 */
export function useSignOut() {
  const qc = useQueryClient();
  const router = useRouter();
  return useCallback(async () => {
    const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (!res?.ok) return false;
    qc.clear();
    clearRecent();
    clearHeldSentiment();
    document.cookie = clearPlanHintCookie(process.env.NEXT_PUBLIC_PLAN_HINT_DOMAIN);
    router.push("/onboarding/auth?mode=sign_in");
    return true;
  }, [qc, router]);
}
