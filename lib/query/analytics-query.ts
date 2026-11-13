import type { ProjectFilters } from "@/lib/stores/useFilterStore";

/** The filter as the scorecards and the Growth Map are asked and keyed (one shape, so every reader of the cache agrees). Dates only with a complete custom range. */
export function analyticsQuery(f: ProjectFilters): { timeframe: string; engines: string; from?: string; to?: string } {
  const custom = f.timeframe === "custom" && !!f.from && !!f.to;
  return { timeframe: f.timeframe, engines: f.engines.join(","), ...(custom ? { from: f.from, to: f.to } : {}) };
}
