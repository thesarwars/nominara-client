/**
 * The persona step comes BEFORE the workspace exists, and the sentiment-alerts setting belongs to a member of a workspace (STORY-195 AC5, decision 96a). So an
 * "off" chosen there is held here, for this tab only, until the workspace step has created the workspace and can write it. "On" is the default and is never held.
 */
const KEY = "nominara.onboarding.sentiment_alerts";

export function holdSentimentOff(): void {
  try {
    sessionStorage.setItem(KEY, "off");
  } catch {
    // Storage blocked: the choice is lost, and Settings > Preferences still has the toggle.
  }
}

/** Reads and clears a held "off". True when there was one. */
export function takeHeldSentimentOff(): boolean {
  try {
    const held = sessionStorage.getItem(KEY) === "off";
    sessionStorage.removeItem(KEY);
    return held;
  } catch {
    return false;
  }
}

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
