/** The six engines (api-specification.md; engines.key). Display names follow the wireframes. */
export const ENGINE_KEYS = ["perplexity", "google_aio", "chatgpt", "google_ai_mode", "gemini", "claude"] as const;
export type EngineKey = (typeof ENGINE_KEYS)[number];

export const ENGINE_LABEL: Record<EngineKey, string> = {
  perplexity: "Perplexity",
  google_aio: "AI Overviews",
  chatgpt: "ChatGPT",
  google_ai_mode: "AI Mode",
  gemini: "Gemini",
  claude: "Claude",
};

export function engineLabel(key: string, displayName?: string | null): string {
  return displayName ?? ENGINE_LABEL[key as EngineKey] ?? key;
}

/** `cadence_runs_per_cycle` (runs per 30-day cycle) rendered as words. Null = not scheduled on this plan. */
export function cadenceLabel(runsPerCycle: number | null): string {
  if (runsPerCycle === null) return "not scheduled";
  if (runsPerCycle >= 28) return "daily";
  if (runsPerCycle >= 8) return "twice weekly";
  if (runsPerCycle >= 4) return "weekly";
  return `${runsPerCycle}× per cycle`;
}

/**
 * The Tools engine set: a plan's `tools.engine_set` takes the first N of these. The two most
 * expensive engines never run in Tools, and there is no engine picker (FR-TL-07).
 */
export const TOOLS_ENGINE_ORDER = ["perplexity", "chatgpt", "google_aio", "google_ai_mode"] as const;
