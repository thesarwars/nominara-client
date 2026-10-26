import type { GrowthMap, Milestone } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";

/**
 * A fixed thirty-day payload for the visual baseline: a two-day brand gap (null, annotated, never bridged), two
 * competitors and their median, a work pin with a measured impact, the three configuration pins, a cadence change
 * and a scoring-version boundary. Every value is literal — nothing here reads a clock. The workspace is west of UTC
 * (America/New_York) and the pins are at 23:30 local — 03:30Z the NEXT UTC day — so the baseline shows each pin on its
 * own local day's point (review round 3), where placing the raw instant drew it most of a day to the right.
 */
const DAYS = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 8, 27 + i)).toISOString().slice(0, 10));
const GAP = new Set([DAYS[10]!, DAYS[11]!]);

const wave = (base: number, slope: number, amp: number, i: number) => Math.round((base + slope * i + amp * Math.sin(i / 2.3)) * 10) / 10;
const points = (base: number, slope: number, amp: number, gaps: boolean) =>
  DAYS.map((d, i) =>
    gaps && GAP.has(d)
      ? { d, visibility_score: null, sov: null, cells: 0, live_ratio: null }
      : { d, visibility_score: wave(base, slope, amp, i), sov: 0.2, cells: 40, live_ratio: 0.7 },
  );

const brand = points(48, 0.6, 2.2, true);
const rivalA = points(62, -0.1, 1.5, false);
const rivalB = points(35, 0.2, 1.8, false);
const median = DAYS.map((d, i) => ({ d, visibility_score: Math.round(((rivalA[i]!.visibility_score! + rivalB[i]!.visibility_score!) / 2) * 10) / 10, sov: null, cells: 80, live_ratio: null }));

const pin = (id: number, day: number, kind: string, title: string, severity: Milestone["severity"], over: Partial<Milestone> = {}): Milestone => ({
  milestone_id: `00000000-0000-4000-8000-0000000000${String(id).padStart(2, "0")}`,
  occurred_at: `${DAYS[day + 1]!}T03:30:00.000Z`,
  kind,
  title,
  detail: null,
  severity,
  source: null,
  affected_engines: [],
  measured_impact: null,
  visible_in_portal: true,
  ...over,
});

export const GROWTH_MAP_VISUAL_FIXTURE: GrowthMap = {
  granularity: "day",
  timeframe: { from: DAYS[0]!, to: DAYS[29]!, timezone: "America/New_York" },
  series: [
    { series_id: "brand", label: "Acme Analytics", entity_type: "brand", color_role: "primary", points: brand, data_source: "demo" },
    { series_id: "competitor:a", label: "Globex", entity_type: "competitor", color_role: "comparison", points: rivalA, data_source: "demo" },
    { series_id: "competitor:b", label: "Initech", entity_type: "competitor", color_role: "comparison", points: rivalB, data_source: "demo" },
    { series_id: "competitor_baseline", label: "Competitor Baseline (median)", entity_type: "derived", color_role: "baseline", points: median, data_source: "demo" },
  ],
  engines: [{ engine_key: "gemini", data_source: "demo" }],
  milestones: [
    pin(1, 5, "competitor_added", "Added competitor Initech", "info"),
    pin(2, 8, "task_completed", "Product schema applied", "positive", {
      measured_impact: { visibility_before: 50.1, visibility_after_14d: 55.3, delta: 5.2, window_days: 14, confidence: "medium", method: "pre_post_mean_diff", caveat: METRIC_COPY.milestone_caveat },
    }),
    pin(3, 17, "engine_model_change", "Gemini model fingerprint changed", "warning", { detail: "gemini-2.5-flash-001 to gemini-2.5-flash-002", affected_engines: ["gemini"], visible_in_portal: false }),
    pin(4, 24, "prompt_set_change", "Prompt set changed", "info", { detail: "3 added, 0 removed of 25" }),
  ],
  annotations: {
    data_gaps: [{ from: DAYS[10]!, to: DAYS[11]!, reason: "engine_unavailable", engines: ["gemini"] }],
    cadence_changes: [{ at: DAYS[14]!, from: "weekly", to: "daily" }],
    scoring_version_changes: [{ at: DAYS[20]!, from: "v0", to: "v1" }],
  },
  summary: { visibility_start: brand[0]!.visibility_score, visibility_end: brand[29]!.visibility_score, visibility_delta: null, best_engine: null, worst_engine: null, competitor_gap_start: null, competitor_gap_end: null },
  point_count: 120,
};
