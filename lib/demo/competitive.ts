/** DEMO ONLY. Displacement events and the competitive panel, derived from the matrix. */
import type { CompetitorPanel, CompetitorRow } from "@/lib/api/contract";
import type { DemoDisplacement as Displacement } from "./models";
import { PLAN_ENGINES, planValue, type Tier } from "./plans";
import { cellFor, promptsOf, uuidFrom } from "./prompts";
import { DAY, hash, isoDay, rng } from "./random";
import type { DemoProject } from "./state";

/** The engines whose captures carry per-element references, so a gap entry can be located in the passage (STORY-057 AC3). */
export const PASSAGE_SCOPED: readonly ("google_aio" | "google_ai_mode")[] = ["google_aio", "google_ai_mode"];

const COUNT: Record<string, number> = { "hubspot-crm": 7, "zendesk-service-hub": 4, "stripe-payments": 2 };

export function displacementsOf(p: DemoProject & { dismissedDisplacements?: string[] }, plan: Tier, includeDismissed = false): Displacement[] {
  if (!p.profile || !p.lastRunAt) return [];
  const dismissed = new Set(includeDismissed ? [] : (p.dismissedDisplacements ?? []));
  const want = COUNT[p.slug] ?? 1;
  const out: Displacement[] = [];
  const engines = PLAN_ENGINES[plan];
  const comps = p.competitors.map((c) => c.name);
  for (const prompt of promptsOf(p).filter((x) => x.status === "active")) {
    if (out.length >= want) break;
    for (const e of engines) {
      if (out.length >= want) break;
      const cell = cellFor(p, prompt, e, "30d");
      if (cell.status !== "parsed" || cell.brand_present) continue;
      const r = rng(hash(`disp|${prompt.id}|${e}`));
      const i = out.length;
      const at = p.lastRunAt - i * 3 * DAY;
      out.push({
        event_id: uuidFrom(p.id, "disp", prompt.id, e),
        prompt_id: prompt.id,
        prompt_text: prompt.text,
        engine_key: e,
        detected_at: new Date(at).toISOString(),
        previous_at: new Date(at - DAY).toISOString(),
        impact_score: Math.round(96 - i * 9 - r() * 4),
        kind: "presence_lost",
        before: { rank: 2, position_class: "ranked" },
        after: { rank: null, position_class: null },
        takers: [
          { label: comps[0] ?? "A competitor", rank: 1, prominence: 0.91, position_class: "recommendation" },
          ...(comps[2] ? [{ label: comps[2], rank: 3, prominence: 0.44, position_class: "ranked" }] : []),
        ],
        citation_gap: [
          { url: "g2.com/categories/crm", held_by: comps.slice(0, 2), note: "you have no G2 profile", ...((PASSAGE_SCOPED as readonly string[]).includes(e) ? { scope: "passage" as const } : {}) },
          { url: "reddit.com/r/sales/comments/1abcd", held_by: comps.slice(0, 1), note: "you are not mentioned in the thread", ...((PASSAGE_SCOPED as readonly string[]).includes(e) ? { scope: "outside_passage" as const } : {}) },
        ],
        concept_gap: [
          { phrase: "SOC 2 Type II", corpus_doc_ratio: 0.72, absent_from: "/products/crm" },
          { phrase: "99.9% uptime SLA", corpus_doc_ratio: 0.44, absent_from: "/products/crm" },
        ],
        recovery_task_count: 3,
        before_result_id: uuidFrom(p.id, prompt.id, e, "before"),
        after_result_id: cell.result_id!,
        recovered_at: i === want - 1 ? new Date(at + 2 * DAY).toISOString() : null,
      });
    }
  }
  return out.filter((d) => !dismissed.has(d.event_id));
}

const DETECTED: Record<string, { name: string; domain: string; appearances: number }[]> = {
  "hubspot-crm": [{ name: "Pipeline Pro", domain: "pipelinepro.io", appearances: 14 }],
  "zendesk-service-hub": [{ name: "Help Scout", domain: "helpscout.com", appearances: 11 }],
  "stripe-payments": [{ name: "Paddle", domain: "paddle.com", appearances: 12 }],
};

/** The competitive panel: you, tracked competitors, then detected-not-tracked (FR-CO-01a, 02a). */
export function competitorPanel(p: DemoProject & { untracked?: string[]; tracked?: string[] }, plan: Tier, timeframe: CompetitorPanel["timeframe"] = "30d", timezone = "UTC", now = Date.now()): CompetitorPanel {
  const engines = PLAN_ENGINES[plan];
  const prof = p.profile;
  const brandScores = Object.fromEntries(engines.map((e) => [e, prof?.engines[e]?.score ?? null]));
  const blended = prof ? Math.round((engines.reduce((a, e) => a + (prof.engines[e]?.score ?? 0), 0) / engines.length) * 10) / 10 : null;
  const nulls = Object.fromEntries(engines.map((e) => [e, null]));
  const rows: CompetitorRow[] = [
    { entity_id: p.id, label: `${p.name}`, root_domain: p.rootDomain, is_brand: true, tracked: true, appearances: null, blended, per_engine: brandScores, sov: prof?.sov ?? null, category_share: null, sentiment: prof?.sentiment ?? null, citation_share: prof?.citationShare ?? null, h2h_win_rate: null, detection_variance: nulls, delta: null },
  ];
  for (const c of p.competitors) {
    const r = rng(hash(`panel|${p.id}|${c.name}`));
    const per = Object.fromEntries(engines.map((e) => [e, prof ? Math.round((c.base + (r() - 0.5) * 10) * 10) / 10 : null]));
    const vals = Object.values(per).filter((v): v is number => v !== null);
    rows.push({
      entity_id: uuidFrom("comp", c.name),
      label: c.name,
      root_domain: `${c.name.toLowerCase().replace(/\s+/g, "")}.com`,
      is_brand: false,
      tracked: true,
      appearances: null,
      blended: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null,
      per_engine: per,
      sov: prof ? Math.round((0.1 + c.base / 220) * 1000) / 1000 : null,
      sentiment: prof ? Math.round(50 + r() * 25) : null,
      citation_share: prof ? Math.round((0.03 + r() * 0.18) * 1000) / 1000 : null,
      h2h_win_rate: prof ? Math.round((0.35 + r() * 0.45) * 100) / 100 : null,
      category_share: null,
      detection_variance: nulls,
      delta: null,
    });
  }
  for (const d of DETECTED[p.slug] ?? []) {
    if (p.competitors.some((c) => c.name === d.name)) continue;
    rows.push({ entity_id: null, label: d.name, root_domain: d.domain, is_brand: false, tracked: false, appearances: d.appearances, blended: null, per_engine: Object.fromEntries(engines.map((e) => [e, null])), sov: 0.093, category_share: null, sentiment: 58, citation_share: 0.03, h2h_win_rate: 0.78, detection_variance: nulls, delta: null });
  }
  const cap = planValue(plan, "competitors.max_per_project");
  const days = timeframe === "7d" ? 7 : timeframe === "90d" ? 90 : 30;
  return {
    project_id: p.id,
    timeframe,
    window: { from: isoDay(now - (days - 1) * DAY), to: isoDay(now), timezone },
    engines,
    // Fabricated answers are `demo`; an unmeasured project has no source to name.
    engine_data_source: Object.fromEntries(engines.map((e) => [e, prof ? ("demo" as const) : null])),
    competitors_cap: typeof cap === "number" ? cap : null,
    tracked_count: p.competitors.length,
    rows,
  };
}
