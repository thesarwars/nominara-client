/**
 * What the command bar remembers (recent actions) is one list per user per workspace. It holds project names and ids, task titles and
 * invitee addresses, so a list shared across a workspace switch or a second sign-in would show one tenant's names inside another.
 */
export const RECENT_PREFIX = "nominara.cmd.recent:";

/** Null until both the user and the workspace are known: nothing is read or written for an unknown owner. */
export function recentKey(userId: string | null | undefined, ws: string | null | undefined): string | null {
  return userId && ws ? `${RECENT_PREFIX}${userId}:${ws}` : null;
}

/** Sign-out: every remembered list on this browser goes, the legacy unkeyed one included. */
export function clearRecent(): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("nominara.cmd.recent")) localStorage.removeItem(k);
  } catch {
    /* storage unavailable: nothing was kept */
  }
}
