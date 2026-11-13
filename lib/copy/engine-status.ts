/**
 * Words for an engine's availability on the project chrome (STORY-031 AC7/AC11), shared by the status pip and the engine filter
 * so they cannot disagree.
 *
 * `delayed` is the EC-06 stage-4 state (the breaker is open while the catalog still says `active`). EC-06 itself names no
 * customer-facing stage-4 state; the word is pending the owner's confirmation (docs carry STORY-031 §5 item 13).
 */
export const ENGINE_AVAILABILITY_LABEL = { degraded: "degraded", delayed: "delayed", healthy: "healthy", unavailable: "unavailable" } as const;

/** The status pip's label for a set of engines at one level, e.g. "degraded — Gemini, ChatGPT". */
export const engineAvailabilityPipLabel = (level: "degraded" | "delayed" | "unavailable", engineNames: readonly string[]): string =>
  `${ENGINE_AVAILABILITY_LABEL[level]} — ${engineNames.join(", ")}`;
