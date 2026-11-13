import { customRangeDays } from "@/lib/filters/custom-range";
/**
 * DEMO ONLY. Derives every analytics payload from a project's Profile, applying the same rules
 * the API applies: deltas are null below n=30, unmeasured values are null, gaps are null points.
 */
import type { GrowthMap, GrowthMapTimeframe, Scorecards, ScorecardEntry, Topic } from "@/lib/api/contract";
import type { Severity } from "@/lib/api/pending";
import type { WorkspaceSummaryWire } from "@/lib/api/contract";
import { ENGINE_LABEL, type EngineKey } from "@/lib/engines";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { cadenceRuns, PLAN_ENGINES, type Tier } from "./plans";
import { clamp, DAY, hash, isoDay, rng, round1 } from "./random";
import { auxScoreOf } from "./aux";
import { sourceIndex } from "./sources";
import { tasksOf } from "./tasks";
import { state, type DemoProject } from "./state";

const TF_DAYS: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90 };
const TF_N: Record<string, number> = { "7d": 0.26, "30d": 1, "90d": 2.85 };
const TF_DELTA: Record<string, number> = { "7d": 0.45, "30d": 1, "90d": 1.7 };

export interface Filters {
  timeframe: string;
  engines: string[];
  topics: string[];
  /** The custom range (STORY-090): both, with `timeframe: "custom"`. */
  from?: string;
  to?: string;
}

export function parseList(v: string | null): string[] {
  return v ? v.split(",").filter(Boolean) : [];
}

function confidence(n: number): "low" | "medium" | "high" {
  return n < 30 ? "low" : n < 120 ? "medium" : "high";
}

function enabledEngines(plan: Tier, filter: string[]): string[] {
  const all = PLAN_ENGINES[plan];
  const sel = filter.length ? all.filter((e) => filter.includes(e)) : all;
  return sel.length ? sel : all;
}

function topicFactor(p: DemoProject, topics: string[]): number {
  if (!topics.length || !p.topics.length) return 1;
  const total = p.topics.reduce((a, t) => a + t.prompt_count, 0);
  const sel = p.topics.filter((t) => topics.includes(t.topic_id)).reduce((a, t) => a + t.prompt_count, 0);
  return total ? Math.max(sel / total, 0.02) : 1;
}

/** Next scheduled run for an engine: daily engines tomorrow 04:00 UTC, weekly ones Sunday 04:00 UTC. */
function nextRun(now: number, runs: number | null): string | null {
  if (runs === null) return null;
  const d = new Date(now);
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 4);
  if (runs >= 28) return new Date(base + DAY).toISOString();
  const toSunday = (7 - d.getUTCDay()) % 7 || 7;
  return new Date(base + toSunday * DAY).toISOString();
}

function lastCaptured(p: DemoProject, now: number, runs: number | null): string | null {
  if (!p.lastRunAt || runs === null) return null;
  if (runs >= 28 || p.lastRunAt - p.createdAt < 7 * DAY) return new Date(p.lastRunAt).toISOString();
  const d = new Date(now);
  const sinceSunday = d.getUTCDay() || 7;
  const lastSunday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - sinceSunday, 4, 7);
  return new Date(Math.min(lastSunday, p.lastRunAt)).toISOString();
}

function emptyEntry(engine: string, display: string | null, runs: number | null): ScorecardEntry {
  return {
    engine_key: engine,
    display_name: display,
    cadence_runs_per_cycle: runs,
    visibility_score: null,
    visibility_delta: null,
    confidence: "low",
    confidence_half_width: null,
    measured_cells: 0,
    metrics: {
      presence_rate: null,
      share_of_voice: null,
      sentiment_score: null,
      citation_share: null,
      rendering_quality: null,
      cells_total: 0,
      cells_present: 0,
      mentions_total: 0,
      citations_total: 0,
      citations_owned: 0,
    },
    metrics_delta: { presence_rate: null, share_of_voice: null, sentiment_score: null, citation_share: null, rendering_quality: null },
    last_captured_at: null,
    next_run_at: null,
    data_source: null,
  };
}

/** Everything the demo backend serves is fabricated, so a measured figure is `demo`; nothing measured stays null. */
const DEMO_BLEND_NONE: Scorecards["blend"] = { policy: "all_measured_engines", live_engines: 0, demo_engines: 0, mixed_engines: 0 };
const seriesSource = (points: { visibility_score: number | null }[]): "demo" | null => (points.some((x) => x.visibility_score !== null) ? "demo" : null);

export function scorecards(p: DemoProject, plan: Tier, f: Filters, timezone: string, now = Date.now()): Scorecards {
  const custom = f.timeframe === "custom" && f.from !== undefined && f.to !== undefined;
  const days = custom ? customRangeDays(f.from!, f.to!) : (TF_DAYS[f.timeframe] ?? 30);
  const engines = enabledEngines(plan, f.engines);
  const window = custom ? { from: f.from!, to: f.to!, timezone } : { from: isoDay(now - (days - 1) * DAY), to: isoDay(now), timezone };
  // A custom range borrows the sample size and delta scale of the preset nearest its length (the demo's figures are fabricated either way).
  const near = custom ? (days <= 7 ? "7d" : days <= 30 ? "30d" : "90d") : f.timeframe;
  const prof = p.profile;
  if (!prof) {
    const list = engines.map((e) => ({ ...emptyEntry(e, ENGINE_LABEL[e as EngineKey], cadenceRuns(plan, e)), next_run_at: nextRun(now, cadenceRuns(plan, e)) }));
    return { project_id: p.id, timeframe: f.timeframe as Scorecards["timeframe"], window, engines: list, blended: emptyEntry("all", null, null), blend: DEMO_BLEND_NONE };
  }
  const tf = TF_N[near] ?? 1;
  const dm = TF_DELTA[near] ?? 1;
  const tfac = topicFactor(p, f.topics);
  const r = rng(hash(`${p.id}|${f.timeframe}${custom ? `|${f.from}|${f.to}` : ""}|${f.topics.join()}`));
  const nTotal = Math.round(prof.n * tf * tfac);
  const nEach = Math.max(1, Math.round(nTotal / PLAN_ENGINES[plan].length));
  const topicShift = f.topics.length ? (r() - 0.5) * 8 : 0;

  const entry = (key: string, score: number, delta: number | null, n: number, display: string | null, runs: number | null): ScorecardEntry => {
    const presence = clamp(prof.presence + (score - avgScore()) / 220, 0, 1);
    const low = n < 30;
    // Ratio deltas keep three decimals; index deltas one.
    const sc = (v: number | null, d: number | null) => (v === null || low || d === null ? null : Math.abs(d) < 1 ? Math.round(d * dm * 1000) / 1000 : round1(d * dm));
    return {
      engine_key: key,
      display_name: display,
      cadence_runs_per_cycle: runs,
      visibility_score: round1(clamp(score + topicShift, 0, 100)),
      visibility_delta: low || delta === null ? null : round1(delta * dm),
      confidence: confidence(n),
      confidence_half_width: n > 0 ? round1(1.96 * 100 * Math.sqrt((presence * (1 - presence)) / n)) : null,
      measured_cells: n,
      metrics: {
        presence_rate: presence,
        share_of_voice: clamp(prof.sov + (score - avgScore()) / 400, 0, 1),
        sentiment_score: prof.sentiment === null ? null : round1(clamp(prof.sentiment + (score - avgScore()) / 6, 0, 100)),
        citation_share: prof.citationShare,
        rendering_quality: prof.rendering === null ? null : round1(clamp(prof.rendering + (score - avgScore()) / 5, 0, 100)),
        cells_total: n,
        cells_present: Math.round(n * presence),
        mentions_total: Math.round(n * presence * 1.4),
        citations_total: Math.round(prof.citations * tf * tfac * (n / Math.max(nTotal, 1))),
        citations_owned: Math.round(prof.owned * tf * tfac * (n / Math.max(nTotal, 1))),
      },
      metrics_delta: {
        presence_rate: sc(presence, prof.presenceDelta),
        share_of_voice: sc(prof.sov, prof.sovDelta),
        sentiment_score: sc(prof.sentiment, prof.sentimentDelta),
        citation_share: sc(prof.citationShare, prof.citationShareDelta),
        rendering_quality: sc(prof.rendering, prof.renderingDelta),
      },
      last_captured_at: key === "all" ? (p.lastRunAt ? new Date(p.lastRunAt).toISOString() : null) : lastCaptured(p, now, runs),
      next_run_at: key === "all" ? null : nextRun(now, runs),
      data_source: n > 0 ? "demo" : null,
    };
  };
  function avgScore() {
    const xs = PLAN_ENGINES[plan].map((e) => prof!.engines[e]?.score ?? 0);
    return xs.reduce((a, b) => a + b, 0) / xs.length;
  }

  const list = engines.map((e) => {
    const ep = prof.engines[e] ?? { score: avgScore(), delta: null };
    return entry(e, ep.score, ep.delta, nEach, ENGINE_LABEL[e as EngineKey], cadenceRuns(plan, e));
  });
  const blendScore = list.reduce((a, x) => a + (x.visibility_score ?? 0), 0) / list.length - topicShift;
  const allSelected = engines.length === PLAN_ENGINES[plan].length;
  const deltas = engines.map((e) => prof.engines[e]?.delta ?? null);
  const blendDelta = allSelected ? prof.blendedDelta : deltas.some((d) => d === null) ? null : deltas.reduce<number>((a, d) => a + (d ?? 0), 0) / deltas.length;
  const blended = entry("all", allSelected ? blendScore : blendScore, blendDelta, nEach * engines.length, null, null);
  const totals = list.reduce(
    (a, x) => ({
      cells: a.cells + x.metrics.cells_total,
      present: a.present + x.metrics.cells_present,
      mentions: a.mentions + x.metrics.mentions_total,
      cit: a.cit + x.metrics.citations_total,
      own: a.own + x.metrics.citations_owned,
    }),
    { cells: 0, present: 0, mentions: 0, cit: 0, own: 0 },
  );
  blended.metrics = {
    ...blended.metrics,
    presence_rate: totals.cells ? totals.present / totals.cells : null,
    share_of_voice: prof.sov,
    sentiment_score: prof.sentiment,
    rendering_quality: prof.rendering,
    cells_total: totals.cells,
    cells_present: totals.present,
    mentions_total: totals.mentions,
    citations_total: totals.cit,
    citations_owned: totals.own,
  };
  return { project_id: p.id, timeframe: f.timeframe as Scorecards["timeframe"], window, engines: list, blended, blend: { policy: "all_measured_engines", live_engines: 0, demo_engines: list.filter((x) => x.data_source === "demo").length, mixed_engines: 0 } };
}

/** STORY-066 — the API's §13 auto-selection (nominara-api contracts/analytics/growth-map-response.schema.ts GROWTH_MAP_GRANULARITY). */
export const GROWTH_MAP_GRANULARITY = { "24h": "hour", "7d": "day", "30d": "day", "90d": "day", "180d": "week", "365d": "week" } as const satisfies Record<GrowthMapTimeframe, GrowthMap["granularity"]>;
const LONG_DAYS: Record<string, number> = { "180d": 180, "365d": 365 };
const HOUR = 3_600_000;

/**
 * The growth map as nominara-api serves it (growth-map.service.ts): `24h` by the hour, `7d/30d/90d` by the day, and
 * `180d/365d` by the week, each week the MEAN of its measured daily values (never a resampled last value) and a week
 * with no measured day null.
 */
export function growthMap(p: DemoProject, plan: Tier, f: Filters, timezone: string, now = Date.now()): GrowthMap {
  if (f.timeframe === "24h") return hourlyGrowthMap(p, plan, f, timezone, now);
  if (f.timeframe === "custom" && f.from !== undefined && f.to !== undefined) {
    // The window as asked: it ENDS at `to`, `days` long, by the day (week above 90 days, as the API's §13 rule for a custom range).
    const days = customRangeDays(f.from, f.to);
    const daily = dailyGrowthMap(p, plan, { ...f, timeframe: "7d" }, timezone, Date.parse(`${f.to}T12:00:00Z`), days);
    return days > 90 ? weeklyGrowthMap(daily) : daily;
  }
  const longDays = LONG_DAYS[f.timeframe];
  if (longDays === undefined) return dailyGrowthMap(p, plan, f, timezone, now);
  // The daily curve ends at the latest (7d) score, so a week and the 7d chart plot the same days identically.
  return weeklyGrowthMap(dailyGrowthMap(p, plan, { ...f, timeframe: "7d" }, timezone, now, longDays));
}

const meanOf = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const medianOf = (values: number[]): number | null => {
  const xs = [...values].sort((a, b) => a - b);
  return xs.length ? (xs.length % 2 ? xs[(xs.length - 1) / 2]! : (xs[xs.length / 2 - 1]! + xs[xs.length / 2]!) / 2) : null;
};

/** Contiguous null runs of the brand series as `no_capture` gaps, over whatever the bucket labels are. */
function nullRuns(points: GrowthMap["series"][number]["points"], endOf: (label: string) => string = (l) => l): GrowthMap["annotations"]["data_gaps"] {
  const gaps: GrowthMap["annotations"]["data_gaps"] = [];
  for (const pt of points) {
    if (pt.visibility_score !== null) continue;
    const last = gaps.at(-1);
    const prevIdx = points.indexOf(pt) - 1;
    if (last && prevIdx >= 0 && points[prevIdx]!.visibility_score === null) last.to = endOf(pt.d);
    else gaps.push({ from: pt.d, to: endOf(pt.d), reason: "no_capture", engines: [] });
  }
  return gaps;
}

function weeklyGrowthMap(daily: GrowthMap): GrowthMap {
  const labels = daily.series[0]?.points.map((pt) => pt.d) ?? [];
  const buckets: { start: number; end: number }[] = [];
  for (let end = labels.length; end > 0; end -= 7) buckets.unshift({ start: Math.max(0, end - 7), end });
  const series = daily.series.map((s) => ({
    ...s,
    points: buckets.map(({ start, end }) => {
      const days = s.points.slice(start, end).filter((pt) => pt.visibility_score !== null);
      if (!days.length) return { d: labels[start]!, visibility_score: null, sov: null, cells: 0, live_ratio: null };
      return {
        d: labels[start]!,
        visibility_score: meanOf(days.map((pt) => pt.visibility_score!)),
        sov: meanOf(days.map((pt) => pt.sov).filter((v): v is number => v !== null)),
        cells: days.reduce((a, pt) => a + pt.cells, 0),
        live_ratio: meanOf(days.map((pt) => pt.live_ratio).filter((v): v is number => v !== null)),
      };
    }),
  }));
  const endOf = (label: string) => labels[(buckets.find((b) => labels[b.start] === label)?.end ?? 1) - 1] ?? label;
  return {
    ...daily,
    granularity: "week",
    series,
    annotations: { ...daily.annotations, data_gaps: nullRuns(series[0]?.points ?? [], endOf) },
    point_count: series.reduce((a, s) => a + s.points.length, 0),
  };
}

function hourlyGrowthMap(p: DemoProject, plan: Tier, f: Filters, timezone: string, now: number): GrowthMap {
  const today = dailyGrowthMap(p, plan, { ...f, timeframe: "7d" }, timezone, now);
  const current = Math.floor(now / HOUR) * HOUR;
  const hours = Array.from({ length: 24 }, (_, i) => current - (23 - i) * HOUR);
  const label = (t: number) => new Date(t).toISOString().replace(".000Z", "Z");
  const measured = (t: number) => p.profile !== null && p.lastRunAt !== null && t <= p.lastRunAt;
  const series = today.series
    .filter((s) => s.entity_type !== "derived")
    .map((s) => {
      const base = [...s.points].reverse().find((pt) => pt.visibility_score !== null)?.visibility_score ?? null;
      return {
        ...s,
        points: hours.map((t) => {
          if (base === null || !measured(t)) return { d: label(t), visibility_score: null, sov: null, cells: 0, live_ratio: null };
          const v = round1(clamp(base + (rng(hash(`${s.series_id}|${p.id}|${t}`))() - 0.5) * 1.6, 0, 100));
          return { d: label(t), visibility_score: v, sov: s.entity_type === "brand" ? round1(v / 2.2) / 100 : null, cells: 4, live_ratio: s.entity_type === "brand" ? 0.7 : null };
        }),
      };
    });
  const competitors = series.filter((s) => s.entity_type === "competitor");
  if (competitors.length) {
    series.push({
      series_id: "competitor_baseline",
      label: "Competitor Baseline (median)",
      entity_type: "derived",
      color_role: "baseline",
      data_source: competitors[0]!.data_source,
      points: hours.map((t, i) => {
        const m = medianOf(competitors.map((c) => c.points[i]!.visibility_score).filter((v): v is number => v !== null));
        return { d: label(t), visibility_score: m === null ? null : round1(m), sov: null, cells: m === null ? 0 : 4 * competitors.length, live_ratio: null };
      }),
    });
  }
  const brand = series[0]?.points ?? [];
  const scored = brand.filter((pt) => pt.visibility_score !== null);
  const start = scored[0]?.visibility_score ?? null;
  const end = scored.at(-1)?.visibility_score ?? null;
  const windowEnd = current + HOUR;
  return {
    ...today,
    granularity: "hour",
    timeframe: { from: label(hours[0]!), to: label(hours[23]!), timezone },
    series,
    milestones: today.milestones.filter((m) => Date.parse(m.occurred_at) >= hours[0]! && Date.parse(m.occurred_at) < windowEnd),
    annotations: { data_gaps: nullRuns(brand), cadence_changes: [], scoring_version_changes: [] },
    summary: { ...today.summary, visibility_start: start, visibility_end: end, visibility_delta: start !== null && end !== null ? round1(end - start) : null, competitor_gap_start: null, competitor_gap_end: null },
    point_count: series.reduce((a, s) => a + s.points.length, 0),
  };
}

function dailyGrowthMap(p: DemoProject, plan: Tier, f: Filters, timezone: string, now = Date.now(), windowDays?: number): GrowthMap {
  const days = windowDays ?? TF_DAYS[f.timeframe] ?? 90;
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  const start = Math.max(today - (days - 1) * DAY, Date.UTC(new Date(p.createdAt).getUTCFullYear(), new Date(p.createdAt).getUTCMonth(), new Date(p.createdAt).getUTCDate()));
  const sc = scorecards(p, plan, f, timezone, now);
  const end = sc.blended.visibility_score;
  const prof = p.profile;
  const dates: number[] = [];
  for (let t = start; t <= today; t += DAY) dates.push(t);

  const geminiGap = [today - 52 * DAY, today - 51 * DAY];
  const selected = f.engines.length ? f.engines : PLAN_ENGINES[plan];
  const gapApplies = prof !== null && PLAN_ENGINES[plan].includes("gemini") && selected.includes("gemini");
  const fullGap = gapApplies && selected.every((e) => e === "gemini");
  const milestoneDay = today - 14 * DAY;

  const brandAt = (t: number): number | null => {
    if (!prof || end === null) return null;
    if (fullGap && geminiGap.includes(t)) return null;
    if (p.lastRunAt === null || t > p.lastRunAt) return null;
    const k = (t - (today - 89 * DAY)) / (89 * DAY);
    const r = rng(hash(`${p.id}|${t}`));
    const bump = p.slug === "hubspot-crm" && t >= milestoneDay ? 0 : p.slug === "hubspot-crm" ? -3.2 : 0;
    const base = prof.startScore + (end - prof.startScore) * Math.pow(clamp(k, 0, 1), 1.3);
    return round1(clamp(base + bump + (r() - 0.5) * 2.4, 0, 100));
  };

  const cellsPerDay = prof ? Math.max(1, Math.round((sc.blended.measured_cells || 0) / Math.max(dates.length, 1))) : 0;
  const series: GrowthMap["series"] = [];
  const brandPoints = dates.map((t) => {
      const v = brandAt(t);
      const rr = rng(hash(`lr|${p.id}|${t}`));
      return { d: isoDay(t), visibility_score: v, sov: v === null ? null : round1(v / 2.2) / 100, cells: v === null ? 0 : cellsPerDay, live_ratio: v === null ? null : round1(0.55 + rr() * 0.3) };
    });
  series.push({
    series_id: "brand",
    label: p.name,
    entity_type: "brand",
    color_role: "primary",
    points: brandPoints,
    data_source: seriesSource(brandPoints),
  });
  const compValues: (number | null)[][] = [];
  for (const c of p.competitors) {
    const vals = dates.map((t) => {
      if (!prof || brandAt(t) === null) return null;
      const r = rng(hash(`${c.name}|${t}`));
      const idx = (t - (today - 89 * DAY)) / DAY;
      return round1(clamp(c.base + c.drift * idx + (r() - 0.5) * 2.2, 0, 100));
    });
    compValues.push(vals);
    const compPoints = dates.map((t, i) => ({ d: isoDay(t), visibility_score: vals[i] ?? null, sov: null, cells: vals[i] === null ? 0 : cellsPerDay, live_ratio: null }));
    series.push({
      series_id: `competitor:${hash(c.name).toString(16)}`,
      label: c.name,
      entity_type: "competitor",
      color_role: "comparison",
      points: compPoints,
      data_source: seriesSource(compPoints),
    });
  }
  if (p.competitors.length) {
    const baselinePoints = dates.map((t, i) => {
      const xs = compValues.map((v) => v[i]).filter((x): x is number => x !== null && x !== undefined).sort((a, b) => a - b);
      const m = xs.length ? (xs.length % 2 ? xs[(xs.length - 1) / 2]! : (xs[xs.length / 2 - 1]! + xs[xs.length / 2]!) / 2) : null;
      return { d: isoDay(t), visibility_score: m === null ? null : round1(m), sov: null, cells: m === null ? 0 : cellsPerDay, live_ratio: null };
    });
    series.push({
      series_id: "competitor_baseline",
      label: "Competitor Baseline (median)",
      entity_type: "derived",
      color_role: "baseline",
      points: baselinePoints,
      data_source: seriesSource(baselinePoints),
    });
  }

  const inWindow = (t: number) => t >= start && t <= today;
  const milestones: GrowthMap["milestones"] = [];
  if (p.slug === "hubspot-crm" && inWindow(milestoneDay)) {
    milestones.push({
      milestone_id: "6d1f8a2c-0b3e-4c5d-9e7f-1a2b3c4d5e01",
      occurred_at: new Date(milestoneDay + 14.4 * 3_600_000).toISOString(),
      kind: "task_completed",
      title: "JSON-LD Product schema added",
      detail: "HUB-142 · /products/crm",
      severity: "positive",
      source: { type: "task", id: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d" },
      affected_engines: ["chatgpt", "perplexity", "google_aio"],
      measured_impact: { visibility_before: 68.1, visibility_after_14d: 74.5, delta: 6.4, window_days: 14, confidence: "medium", method: "pre_post_mean_diff", caveat: METRIC_COPY.milestone_caveat },
      visible_in_portal: true,
    });
  }
  if (p.slug === "hubspot-crm" && inWindow(today - 30 * DAY)) {
    milestones.push({
      milestone_id: "6d1f8a2c-0b3e-4c5d-9e7f-1a2b3c4d5e02",
      occurred_at: new Date(today - 30 * DAY + 9 * 3_600_000).toISOString(),
      kind: "engine_model_change",
      title: "ChatGPT search model fingerprint changed",
      detail: null,
      severity: "warning",
      source: null,
      affected_engines: ["chatgpt"],
      measured_impact: null,
      visible_in_portal: false,
    });
  }
  for (const extra of (p as { extraMilestones?: GrowthMap["milestones"] }).extraMilestones ?? []) if (inWindow(Date.parse(extra.occurred_at) - (Date.parse(extra.occurred_at) % DAY))) milestones.push(extra);
  const gaps: GrowthMap["annotations"]["data_gaps"] =
    gapApplies && inWindow(geminiGap[0]!) ? [{ from: isoDay(geminiGap[0]!), to: isoDay(geminiGap[1]!), reason: "engine_unavailable", engines: ["gemini"] }] : [];

  const brand = series[0]!.points.map((x) => x.visibility_score);
  const firstVal = brand.find((v) => v !== null) ?? null;
  const lastVal = [...brand].reverse().find((v) => v !== null) ?? null;
  const maxComp = (i: number) => {
    const xs = compValues.map((v) => v[i]).filter((x): x is number => x !== null && x !== undefined);
    return xs.length ? Math.max(...xs) : null;
  };
  const fi = brand.findIndex((v) => v !== null);
  const li = brand.length - 1 - [...brand].reverse().findIndex((v) => v !== null);
  const gapAt = (i: number) => (i < 0 || brand[i] === null || maxComp(i) === null ? null : round1(brand[i]! - maxComp(i)!));
  const engineRank = [...sc.engines].filter((e) => e.visibility_score !== null).sort((a, b) => b.visibility_score! - a.visibility_score!);

  return {
    granularity: "day",
    timeframe: { from: isoDay(start), to: isoDay(today), timezone },
    series,
    engines: sc.engines.map((e) => ({ engine_key: e.engine_key, data_source: e.data_source ?? null })),
    milestones,
    annotations: { data_gaps: gaps, cadence_changes: [], scoring_version_changes: [] },
    summary: {
      visibility_start: firstVal,
      visibility_end: lastVal,
      visibility_delta: firstVal !== null && lastVal !== null ? round1(lastVal - firstVal) : null,
      best_engine: engineRank[0]?.engine_key ?? null,
      worst_engine: engineRank.at(-1)?.engine_key ?? null,
      competitor_gap_start: fi >= 0 ? gapAt(fi) : null,
      competitor_gap_end: li < brand.length ? gapAt(li) : null,
    },
    point_count: series.reduce((a, s) => a + s.points.length, 0),
  };
}

/** Open task counts by severity, from the live task list so every surface agrees. */
export function openBySeverity(p: DemoProject): Record<Severity, number> {
  const out: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  if (!p.profile) return out;
  for (const t of tasksOf(p)) if (t.severity && (t.status === "todo" || t.status === "in_progress" || t.status === "in_review")) out[t.severity] += 1;
  return out;
}

type ProjectSummaryRow = WorkspaceSummaryWire["projects"][number];

/**
 * The latest scan as the list serves it (STORY-175): the project's newest demo run if one exists (so a
 * scan started in the demo is seen moving queued -> running -> done), else a finished, rolled-up scan
 * for a project that has measurements, else null (never scanned).
 */
export function lastScanOf(p: DemoProject): NonNullable<ProjectSummaryRow["last_scan"]> | null {
  const newest = [...state().runs.values()].filter((r) => r.run.project_id === p.id).sort((a, b) => b.queuedAt - a.queuedAt)[0];
  if (newest) {
    const r = newest.run;
    const terminal = r.status !== "queued" && r.status !== "running";
    return {
      run_id: r.run_id,
      status: r.status,
      trigger: r.trigger,
      planned_cells: r.planned,
      settled_cells: r.captured + r.skipped + r.failed,
      captured_cells: r.captured,
      started_at: r.started_at,
      completed_at: r.finished_at,
      rolled_up: terminal && (r.status === "completed" || r.status === "partial") ? !!p.profile : false,
    };
  }
  if (!p.profile || p.lastRunAt === null) return null;
  const n = p.promptsActive * 6;
  return {
    run_id: p.id,
    status: "completed",
    trigger: "scheduled",
    planned_cells: n,
    settled_cells: n,
    captured_cells: n,
    started_at: new Date(p.lastRunAt - 9 * 60_000).toISOString(),
    completed_at: new Date(p.lastRunAt).toISOString(),
    rolled_up: true,
  };
}

export function summaryRow(p: DemoProject, plan: Tier, timezone: string): ProjectSummaryRow {
  const sc = scorecards(p, plan, { timeframe: "30d", engines: [], topics: [] }, timezone);
  const gm = growthMap(p, plan, { timeframe: "30d", engines: [], topics: [] }, timezone);
  const t = openBySeverity(p);
  const prof = p.profile;
  const score = sc.blended.metrics.sentiment_score;
  const engineScores = sc.engines
    .filter((e) => e.visibility_score !== null)
    .sort((a, b) => b.visibility_score! - a.visibility_score!)
    .map((e) => ({ engine_key: e.engine_key, score: e.visibility_score!, delta_30d: e.visibility_delta, data_source: "demo" as const }));
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    root_domain: p.rootDomain,
    kind: "brand",
    status: p.status,
    paused_by_downgrade_at: null,
    discovery_status: p.discoveryStatus,
    prompts_active: p.promptsActive,
    prompts_cap: p.promptsCap,
    open_task_count: t.critical + t.high + t.medium + t.low,
    open_tasks_by_severity: t,
    domain_verified_at: null,
    created_at: new Date(p.createdAt).toISOString(),
    visibility_blended: sc.blended.visibility_score,
    visibility_delta_30d: sc.blended.visibility_delta,
    rendering_quality: sc.blended.metrics.rendering_quality,
    rendering_delta_30d: sc.blended.metrics_delta.rendering_quality,
    source_coverage: prof ? sourceIndex(p, "30d").source_coverage : null,
    aux_score_current: auxScoreOf(p),
    sentiment_score: score,
    sentiment_delta_30d: sc.blended.metrics_delta.sentiment_score,
    // Same bands as the API's sentimentBand (section 6); null exactly when the score is.
    sentiment_band: score === null ? null : score >= 70 ? "positive" : score >= 45 ? "neutral" : "negative",
    confidence: sc.blended.measured_cells > 0 ? sc.blended.confidence : null,
    engine_scores: engineScores.length ? engineScores : null,
    sparkline_30d: gm.series[0]?.points.map((x) => x.visibility_score) ?? [],
    demo_seeded: true,
    last_scan: lastScanOf(p),
  };
}

/** A topic as `GET /projects/{id}/topics` serves it. Only what the demo can derive is set; the rest is unmeasured, so null (never 0). */
export function topicWire(p: DemoProject, t: { topic_id: string; label: string; prompt_count: number }, visibility: number | null): Topic {
  return {
    topic_id: t.topic_id,
    project_id: p.id,
    label: t.label,
    label_source: "auto",
    prompt_count: t.prompt_count,
    commercial_intent: 0.5,
    visibility_score: visibility,
    authority_rank: null,
    leader_entity_id: null,
    gap_priority: null,
    achievability: null,
    computed_at: null,
  };
}

/** The demo's internal queue row; the wire shape (contract ActionItem) is built from it in tasks.ts. */
export interface DemoActionItem {
  task_id: string;
  severity: Severity;
  kind: "content" | "technical" | "authority" | "monitoring";
  project: { project_id: string; slug: string; name: string };
  title: string;
  rule_code: string;
  impact_score: number;
  effort: "XS" | "S" | "M" | "L" | "XL";
  primary_action: { label: string; href: string } | null;
}

function kindOf(rule: string): DemoActionItem["kind"] {
  if (rule.startsWith("AUX")) return "technical";
  if (/SOURCE|ENTITY/.test(rule)) return "authority";
  if (/RENDER|TOPIC|CONTENT/.test(rule)) return "content";
  return "monitoring";
}

const NAMED: Record<string, Omit<DemoActionItem, "task_id" | "project" | "kind">[]> = {
  "zendesk-service-hub": [
    { severity: "critical", title: "robots.txt blocks GPTBot and ClaudeBot on the entire domain", rule_code: "AUX-R-001", impact_score: 96, effort: "XS", primary_action: { label: "Fix now", href: "aux" } },
    { severity: "critical", title: "Share of voice −21.5% on 4 high-intent Perplexity prompts (7d)", rule_code: "TG-SOV-DROP-ENGINE", impact_score: 91, effort: "M", primary_action: { label: "Diagnose", href: "competitors" } },
  ],
  "hubspot-crm": [
    { severity: "high", title: "JSON-LD Product schema missing featureList on /products/crm", rule_code: "AUX-R-014", impact_score: 74, effort: "S", primary_action: { label: "Copy patch", href: "aux" } },
  ],
  "stripe-payments": [
    { severity: "high", title: "Not cited on reddit.com (38% influence weight, seedable, critical gap)", rule_code: "TG-SOURCE-ABSENCE", impact_score: 72, effort: "L", primary_action: { label: "Playbook", href: "sources" } },
  ],
};

const GENERIC: Record<Severity, { title: string; rule: string; effort: DemoActionItem["effort"] }[]> = {
  critical: [{ title: "Negative sentiment spike on ChatGPT answers about pricing", rule: "TG-SENTIMENT-NEGATIVE", effort: "M" }],
  high: [
    { title: "Rendering Quality down on AI Mode — price no longer shown", rule: "TG-RENDER-SCHEMA", effort: "S" },
    { title: "Competitor overtook you on Gemini for “best for small teams”", rule: "TG-COMPETITOR-GAIN", effort: "M" },
  ],
  medium: [
    { title: "Wikidata entity is missing core fields", rule: "TG-ENTITY-NODE", effort: "S" },
    { title: "Owned citations down 25% on comparison prompts", rule: "TG-CITATION-LOSS", effort: "M" },
  ],
  low: [{ title: "Five priority prompts have unstable answers", rule: "TG-PROMPT-UNSTABLE", effort: "XS" }],
};

const SEV_ORDER: Severity[] = ["critical", "high", "medium", "low"];

export function actionItems(projects: DemoProject[]): DemoActionItem[] {
  const out: DemoActionItem[] = [];
  for (const p of projects) {
    if (!p.profile) continue;
    const named = NAMED[p.slug] ?? [];
    for (const sev of SEV_ORDER) {
      const want = p.profile.tasks[sev];
      const mine = named.filter((n) => n.severity === sev).slice(0, want);
      for (let i = 0; i < want; i++) {
        const base = mine[i];
        const g = GENERIC[sev][i % GENERIC[sev].length]!;
        const r = rng(hash(`${p.id}|${sev}|${i}`));
        const item = base ?? {
          severity: sev,
          title: g.title,
          rule_code: g.rule,
          impact_score: Math.round({ critical: 85, high: 65, medium: 45, low: 25 }[sev] + r() * 10),
          effort: g.effort,
          primary_action: null,
        };
        out.push({
          ...item,
          kind: kindOf(item.rule_code),
          task_id: `tsk-${p.slug}-${sev}-${i}`,
          project: { project_id: p.id, slug: p.slug, name: p.name },
          primary_action: item.primary_action ? { label: item.primary_action.label, href: `/p/${p.slug}/${item.primary_action.href}` } : null,
        });
      }
    }
  }
  return out.sort((a, b) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity) || b.impact_score - a.impact_score);
}
