/**
 * The persona step comes BEFORE the workspace exists, and the sentiment-alerts setting belongs to a member of a workspace (STORY-195 AC5, decision 96a). So an
 * "off" chosen there is held here, for this tab only, until the workspace step has created the workspace and can write it. "On" is the default and is never held.
 */
const KEY = "nominara.onboarding.sentiment_alerts";

/**
 * The held choice is tied to the person who made it: `{ userId, at }`. It is applied only for that signed-in user and only while recent. 30 minutes is a
 * builder's bound (persona to a created workspace is minutes; past half an hour the person has walked away and the choice is no longer fresh intent).
 * Anything else is removed unread: another user on this tab never inherits it.
 */
export const HELD_SENTIMENT_MAX_AGE_MS = 30 * 60_000;

export function holdSentimentOff(userId: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ userId, at: Date.now() }));
  } catch {
    // Storage blocked: the choice is lost, and Settings > Preferences still has the toggle.
  }
}

/** Reads and clears a held "off". True only when it was held by `userId` and is recent; a foreign, stale or unreadable one is cleared and is false. */
export function takeHeldSentimentOff(userId: string | null | undefined): boolean {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw || !userId) return false;
    const held = JSON.parse(raw) as { userId?: unknown; at?: unknown };
    return held.userId === userId && typeof held.at === "number" && Date.now() - held.at >= 0 && Date.now() - held.at <= HELD_SENTIMENT_MAX_AGE_MS;
  } catch {
    return false;
  }
}

/** Sign-out, a workspace switch, or "on" chosen: nothing is held. */
export function clearHeldSentiment(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/** One sentence, used wherever the setting is offered: what it does and that it reaches nobody else. */
export const SENTIMENT_ALERTS_COPY = {
  label: "Sentiment alerts",
  what: "Alert me when sentiment about my brand turns sharply negative, in email and your inbox.",
  onlyYou: "This only affects you. Teammates choose for themselves, and nobody else’s alerts change.",
} as const;
