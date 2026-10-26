import type { GrowthMapGranularity, Milestone } from "@/lib/api/contract";
import { fmtDate, fmtDateTime } from "@/lib/format";

/**
 * STORY-066 — the pure halves of the Growth Map's marks, so the rules are testable without a canvas.
 *
 * AC9: "The three configuration kinds — model fingerprint change, material prompt-set change, competitor added — are
 * emitted and rendered as distinct low-emphasis markers." They are the events most likely to CAUSE a movement that has
 * nothing to do with the customer's work; drawn like a work pin they would read as achievements, hidden they would make
 * every other pin less trustworthy (schemas/milestones: "They render as distinct low-emphasis markers").
 */
export const CONFIG_MILESTONE_KINDS: readonly string[] = ["engine_model_change", "prompt_set_change", "competitor_added"];

export interface MilestoneMark {
  readonly emphasis: "low" | "normal";
  /** The accessible name: a configuration change says so, so a screen reader hears the same distinction. */
  readonly label: string;
}

export function milestoneMark(m: Milestone): MilestoneMark {
  return CONFIG_MILESTONE_KINDS.includes(m.kind)
    ? { emphasis: "low", label: `Configuration change: ${m.title}` }
    : { emphasis: "normal", label: `Milestone: ${m.title}` };
}

const DAY_S = 86_400;
const HOUR_S = 3_600;

/**
 * A point's x position in epoch seconds. An `hour` label is already a UTC instant (`YYYY-MM-DDTHH:00:00Z`); a `day`
 * or `week` label is a date, placed at its midnight UTC (a week at its first day).
 */
export function pointSeconds(d: string, granularity: GrowthMapGranularity): number {
  return granularity === "hour" ? Date.parse(d) / 1000 : Date.parse(`${d}T00:00:00Z`) / 1000;
}

/**
 * The x extent to shade for a gap. A day or an hour gap is centred on its points (half a bucket either side); a WEEKLY
 * gap's `to` is the last DAY of its last bucket (the server extends it), so the band runs to the end of that day.
 */
export function gapBand(gap: { from: string; to: string }, granularity: GrowthMapGranularity): [number, number] {
  if (granularity === "week") return [pointSeconds(gap.from, "week"), pointSeconds(gap.to, "week") + DAY_S];
  const half = granularity === "hour" ? HOUR_S / 2 : DAY_S / 2;
  return [pointSeconds(gap.from, granularity) - half, pointSeconds(gap.to, granularity) + half];
}

/**
 * A point's label. An `hour` is an instant, shown in the workspace timezone with its time. A `day` or `week` label is
 * ALREADY the workspace-local date (the server resolved it), so it is printed as that date: formatting its UTC midnight
 * in a zone west of UTC would print the day before — the panel's table and the gap banners print it as-is, and the
 * chart must agree with them.
 */
export function pointLabel(d: string, granularity: GrowthMapGranularity, timeZone: string): string {
  return granularity === "hour" ? fmtDateTime(d, timeZone) : fmtDate(new Date(pointSeconds(d, granularity) * 1000).toISOString(), "UTC");
}
