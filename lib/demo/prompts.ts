/**
 * DEMO ONLY. Prompt sets, the prompt × engine matrix and full parser documents, derived
 * deterministically from a project so every view of the same cell agrees.
 */
import type { Matrix, MatrixCell, PromptListItem, ResultDocument } from "@/lib/api/contract";
import { ENGINE_LABEL, type EngineKey } from "@/lib/engines";
import { PLAN_ENGINES, type Tier } from "./plans";
import { clamp, DAY, hash, rng } from "./random";
import type { DemoProject } from "./state";

type Archetype = PromptListItem["intent_archetype"];
type Funnel = PromptListItem["funnel_stage"];

export const ARCHETYPES: { a: Archetype; f: Funnel; t: string[] }[] = [
  { a: "recommendation", f: "decision", t: ["most reliable {cat} for a 50-rep sales team", "which {cat} do experts recommend for B2B teams", "best {cat} for a 10-person startup"] },
  { a: "head_to_head", f: "consideration", t: ["{brand} vs {comp} for mid-market teams", "is {comp} better than {brand}"] },
  { a: "alternatives", f: "consideration", t: ["best alternatives to {comp}", "cheaper alternatives to {comp}"] },
  { a: "use_case_fit", f: "consideration", t: ["{cat} for agencies managing many clients", "{cat} for remote sales teams"] },
  { a: "pricing_value", f: "consideration", t: ["how much does a {cat} cost per seat", "best value {cat} for small business"] },
  { a: "integration_capability", f: "consideration", t: ["{cat} that integrates with Slack and Gmail", "{cat} with the best API"] },
  { a: "objection_risk", f: "decision", t: ["downsides of {brand}", "common complaints about {comp}"] },
  { a: "migration_switching", f: "decision", t: ["how hard is it to switch {cat}", "migrating from {comp} to another {cat}"] },
  { a: "compliance_security", f: "decision", t: ["SOC 2 compliant {cat}", "{cat} with EU data residency"] },
  { a: "scale_fit", f: "decision", t: ["{cat} that scales to 500 users", "enterprise {cat} with a 99.9% uptime SLA"] },
  { a: "vertical_fit", f: "awareness", t: ["{cat} for healthcare companies", "{cat} for SaaS companies"] },
  { a: "feature_specific", f: "awareness", t: ["{cat} with the best reporting dashboards", "{cat} with built-in AI forecasting"] },
  { a: "implementation_effort", f: "consideration", t: ["fastest {cat} to set up", "{cat} that needs no consultant to implement"] },
  { a: "support_quality", f: "consideration", t: ["{cat} with the best customer support", "which {cat} has 24/7 support"] },
  { a: "buyer_shortlist", f: "decision", t: ["top 5 {cat} tools in 2026", "shortlist of {cat} vendors for procurement"] },
];

const CATEGORY: Record<string, string> = { "hubspot-crm": "CRM", "stripe-payments": "payment platform", "zendesk-service-hub": "help desk software" };

export function uuidFrom(...parts: (string | number)[]): string {
  const h = (s: string) => hash(s).toString(16).padStart(8, "0");
  const k = parts.join("|");
  const a = h(k) + h(`${k}#1`) + h(`${k}#2`) + h(`${k}#3`);
  return `${a.slice(0, 8)}-${a.slice(8, 12)}-4${a.slice(13, 16)}-8${a.slice(17, 20)}-${a.slice(20, 32)}`;
}

export interface DemoPrompt extends PromptListItem {
  topic: string | null;
}

/** The project's prompt set, generated once and then mutated in place by the API routes. */
export function promptsOf(p: DemoProject & { prompts?: DemoPrompt[] }): DemoPrompt[] {
  if (p.prompts) return p.prompts;
  const cat = CATEGORY[p.slug] ?? "software";
  const comp = p.competitors[0]?.name ?? "the market leader";
  const total = p.promptsActive + (p.profile ? 3 : 0);
  const topicSlots = p.topics.flatMap((t) => Array.from({ length: t.prompt_count }, () => t.topic_id));
  const r = rng(p.seed);
  const out: DemoPrompt[] = [];
  for (let i = 0; i < total; i++) {
    const arch = ARCHETYPES[i % ARCHETYPES.length]!;
    const cycle = Math.floor(i / ARCHETYPES.length);
    const tpl = arch.t[cycle % arch.t.length]!;
    const comp2 = p.competitors[cycle % Math.max(p.competitors.length, 1)]?.name ?? comp;
    const MOD = ["", " in 2026", " for a growing team", " according to reviewers"];
    const text = tpl.replace("{cat}", cat).replace("{brand}", p.name).replace("{comp}", comp2) + (cycle >= arch.t.length ? MOD[cycle % MOD.length] : "");
    const archived = i >= p.promptsActive;
    const topic = topicSlots[i] ?? null;
    const stability = Math.round((0.35 + r() * 0.63) * 100) / 100;
    out.push({
      id: uuidFrom(p.id, "prompt", i),
      text,
      text_hash: `sha256:${(hash(text).toString(16) + "0".repeat(64)).slice(0, 64)}`,
      intent_archetype: arch.a,
      funnel_stage: arch.f,
      status: archived ? "archived" : "active",
      paused_by_downgrade_at: null,
      is_priority: i % 3 === 0,
      generation_source: i < 10 ? "discovery" : "generated",
      generation_batch_id: null,
      cluster_id: topic,
      stability_score: p.profile ? stability : null,
      last_captured_at: p.lastRunAt ? new Date(p.lastRunAt).toISOString() : null,
      created_at: new Date(p.createdAt + i * 3_600_000).toISOString(),
      topic,
    });
  }
  (p as { prompts?: DemoPrompt[] }).prompts = out;
  return out;
}

function engineScore(p: DemoProject, e: string): number {
  return p.profile?.engines[e]?.score ?? 50;
}

export function cellFor(p: DemoProject, prompt: DemoPrompt, engine: string, timeframe: string): MatrixCell {
  const base = { engine_key: engine, error_code: null, last_success_at: null, cache_layer: null, cache_age_ms: null, data_source: null } as const;
  if (!p.profile || !p.lastRunAt)
    return { ...base, result_id: null, status: "pending", captured_at: null, brand_present: null, brand_rank_position: null, sov: null, sentiment_label: null, position_class: null, flags: null };
  const r = rng(hash(`${prompt.id}|${engine}|${timeframe}`));
  const fail = r() < (engine === "gemini" ? 0.07 : 0.025);
  const capturedAt = p.lastRunAt - Math.floor(r() * 6) * 3_600_000;
  if (fail)
    return {
      ...base,
      result_id: null,
      status: "failed",
      error_code: "engine_timeout",
      captured_at: null,
      last_success_at: new Date(capturedAt - 2 * DAY).toISOString(),
      brand_present: null,
      brand_rank_position: null,
      sov: null,
      sentiment_label: null,
      position_class: null,
      flags: null,
    };
  const s = engineScore(p, engine) / 100;
  const present = r() < clamp(s * 1.08 - (prompt.stability_score !== null && prompt.stability_score < 0.5 ? 0.15 : 0), 0.05, 0.98);
  const cached = r() < 0.15;
  const ageMs = cached ? (1 + Math.floor(r() * 7)) * 3_600_000 : 0;
  const rank = present ? clamp(1 + Math.floor(r() * 4 * (1.15 - s)), 1, 6) : null;
  const sov = present ? Math.round(clamp(0.12 + s * 0.45 - (rank! - 1) * 0.06 + (r() - 0.5) * 0.1, 0.03, 0.9) * 100) / 100 : 0;
  const sentScore = (p.profile.sentiment ?? 60) + (r() - 0.5) * 40;
  const sentiment = !present ? "absent" : sentScore >= 70 ? "positive" : sentScore >= 45 ? "neutral" : "negative";
  return {
    ...base,
    result_id: uuidFrom(p.id, prompt.id, engine, timeframe),
    status: "parsed",
    data_source: "demo",
    captured_at: new Date(capturedAt - ageMs).toISOString(),
    last_success_at: new Date(capturedAt - ageMs).toISOString(),
    cache_layer: cached ? "l1" : "live",
    cache_age_ms: cached ? ageMs : 0,
    brand_present: present,
    brand_rank_position: rank,
    sov,
    sentiment_label: sentiment,
    // STORY-091 AC5: where the brand sits in the answer (null where it is not named: never a default class) and the parse's flags (`[]` = a capture with none).
    position_class: present ? (rank === 1 ? "recommendation" : rank! <= 3 ? "ranked" : "neutral_list") : null,
    flags: [],
  };
}

export function matrixFor(p: DemoProject, plan: Tier, timeframe: string, engines: string[]): Matrix {
  const keys = (engines.length ? PLAN_ENGINES[plan].filter((e) => engines.includes(e)) : PLAN_ENGINES[plan]) as string[];
  const rows = promptsOf(p).filter((x) => x.status !== "archived");
  return {
    project_id: p.id,
    timeframe: timeframe as Matrix["timeframe"],
    engine_keys: keys,
    engines: keys.map((k) => ({ engine_key: k, data_source: p.profile && p.lastRunAt ? "demo" : null })),
    prompts: rows.map((x) => ({
      prompt_id: x.id,
      text: x.text,
      intent_archetype: x.intent_archetype,
      funnel_stage: x.funnel_stage,
      is_priority: x.is_priority,
      cells: keys.map((e) => cellFor(p, x, e, timeframe)),
    })),
  };
}

/** Finds the (prompt, engine, timeframe) behind a result id. */
export function locateResult(p: DemoProject, resultId: string): { prompt: DemoPrompt; engine: string; timeframe: string } | null {
  for (const tf of ["30d", "7d", "90d"])
    for (const prompt of promptsOf(p))
      for (const engine of Object.keys(ENGINE_LABEL)) if (uuidFrom(p.id, prompt.id, engine, tf) === resultId) return { prompt, engine, timeframe: tf };
  return null;
}

const REASONS = ["its pipeline workflows are intuitive and quick to adopt", "reporting is flexible without needing an analyst", "it scales cleanly as the team grows", "pricing is transparent at every tier"];
const CAVEATS = ["setup takes longer than expected", "advanced reporting sits on a higher tier", "support response times vary"];

/**
 * STORY-077 R2: `rawWindowDays` is the workspace's raw-capture retention in force (a number of days; null = no limit). A capture older than it is
 * `raw_expired`: the facts stay, the text is gone (`""`, `char_count` 0 = "not available"), the excerpt is kept, and there is nothing to highlight.
 */
export function resultDocument(p: DemoProject, prompt: DemoPrompt, engine: string, timeframe: string, override?: { present: boolean; rank: number; resultId: string; capturedAt: string }, rawWindowDays: number | null = null): ResultDocument {
  const base = cellFor(p, prompt, engine, timeframe);
  const cell = override ? { ...base, result_id: override.resultId, brand_present: override.present, brand_rank_position: override.rank, sentiment_label: "positive" as const, sov: 0.31, captured_at: override.capturedAt, cache_layer: "live" as const } : base;
  const r = rng(hash(`doc|${prompt.id}|${engine}`));
  const comps = p.competitors.map((c) => c.name);
  type Ent = { label: string; type: "brand" | "competitor" | "other"; id: string | null; sentiment: "positive" | "neutral" | "negative" };
  const others: Ent[] = [...comps.map((c) => ({ label: c, type: "competitor" as const, id: uuidFrom("comp", c), sentiment: "neutral" as const })), { label: "Pipeline Pro", type: "other", id: null, sentiment: "neutral" }];
  const brand: Ent = { label: p.name, type: "brand", id: p.id, sentiment: cell.sentiment_label === "negative" ? "negative" : cell.sentiment_label === "neutral" ? "neutral" : "positive" };
  const order: Ent[] = [...others];
  if (cell.brand_present && cell.brand_rank_position) order.splice(Math.min(cell.brand_rank_position - 1, order.length), 0, brand);
  const ranked = order.slice(0, Math.max(3, Math.min(order.length, 5)));
  if (ranked[0] && ranked[0].type !== "brand") ranked[0] = { ...ranked[0], sentiment: "positive" };

  let text = `Here is how the options compare for "${prompt.text}".\n\n`;
  const entities: ResultDocument["entities"] = [];
  const highlights: ResultDocument["highlight_map"] = [];
  ranked.forEach((e, i) => {
    const prefix = `${i + 1}. `;
    text += prefix;
    const start = text.length;
    text += e.label;
    const end = text.length;
    const sentence =
      i === 0
        ? ` is the most recommended choice here, because ${REASONS[Math.floor(r() * REASONS.length)]}.`
        : i === 1
          ? ` is a strong alternative; ${REASONS[Math.floor(r() * REASONS.length)]}.`
          : ` is also worth considering, though some reviewers say ${CAVEATS[Math.floor(r() * CAVEATS.length)]}.`;
    text += `${sentence}\n`;
    const sentimentLabel = e.sentiment;
    highlights.push({ char_start: start, char_end: end, class: `${e.type}-${sentimentLabel}` as ResultDocument["highlight_map"][number]["class"], entity_id: e.id });
    entities.push({
      entity_type: e.type,
      entity_id: e.id,
      label: e.label,
      matched_alias: e.label,
      occurrences: [{ occurrence_index: 0, char_start: start, char_end: end, first_token_index: start, list_position: i + 1, in_link: false }],
      rank_position: i + 1,
      prominence: Math.round((0.9 - i * 0.17) * 1000) / 1000,
      render: { form: i === 0 ? "featured" : "described", attrs: i === 0 ? ["description", "link"] : ["description"], score: i === 0 ? 0.16 : 0.1 },
      position_class: i === 0 ? "recommendation" : i === 1 ? "ranked" : "also_consider",
      answer_form: "ranked_list",
      sentiment: {
        label: sentimentLabel,
        score: sentimentLabel === "positive" ? 0.72 : sentimentLabel === "negative" ? -0.55 : 0.05,
        confidence: 0.9,
        method: "lexicon",
        evidence_char_start: start,
        evidence_char_end: end + sentence.length,
        negative_reasons: sentimentLabel === "negative" ? ["performance_caveat"] : [],
      },
    });
  });
  text += `\nIn short: shortlist the first two, then compare pricing and support for your team size.`;

  const domains = [
    ...(cell.brand_present ? [{ d: p.rootDomain, owned: true, comp: false, cls: "vendor_owned" }] : []),
    { d: "g2.com", owned: false, comp: false, cls: "review_marketplace" },
    { d: "reddit.com", owned: false, comp: false, cls: "community_forum" },
    { d: "capterra.com", owned: false, comp: false, cls: "review_marketplace" },
    ...(comps[0] ? [{ d: `${comps[0].toLowerCase().replace(/\s+/g, "")}.com`, owned: false, comp: true, cls: "vendor_owned" }] : []),
  ].slice(0, 4);
  const citations: ResultDocument["citations"] = domains.map((x, i) => ({
    slot_index: i + 1,
    raw_url: `https://${x.d}/${i === 0 ? "products" : "best-tools"}?utm_source=${engine}`,
    normalized_url: `https://${x.d}/${i === 0 ? "products" : "best-tools"}`,
    domain: x.d,
    path: i === 0 ? "/products" : "/best-tools",
    anchor_text: null,
    title: null,
    is_owned: x.owned,
    is_competitor: x.comp,
    source_class: x.cls,
    http_status: 200,
    resolved_at: cell.captured_at,
    position_weight: Math.round((1 / Math.sqrt(i + 1)) * 1000) / 1000,
    text_fragment: null,
  }));
  const owned = citations.filter((c) => c.is_owned).length;
  const capturedAtMs = Date.parse(cell.captured_at ?? "") || Date.now();
  const rawExpired = rawWindowDays !== null && Date.now() - capturedAtMs > rawWindowDays * DAY;
  return {
    schema: "answer_capture.v3",
    result_id: cell.result_id ?? uuidFrom("none"),
    project_id: p.id,
    run_id: uuidFrom(p.id, "run", p.lastRunAt ?? 0),
    prompt: { prompt_id: prompt.id, text: prompt.text, intent_archetype: prompt.intent_archetype, funnel_stage: prompt.funnel_stage, cluster_id: prompt.cluster_id },
    engine: { key: engine, display_name: ENGINE_LABEL[engine as EngineKey] ?? engine, capture_mode: engine.startsWith("google") ? "licensed_serp" : "api", adapter_version: `${engine}@3.4.1`, model_fingerprint: `${engine}-2026-09` },
    capture: {
      captured_at: cell.captured_at ?? new Date().toISOString(),
      sample_index: 0,
      latency_ms: 2000 + Math.floor(r() * 7000),
      response_tokens_est: Math.round(text.length / 4),
      response_chars: rawExpired ? 0 : text.length,
      truncated: false,
      content_hash: `sha256:${hash(text).toString(16)}`,
      normalizer_version: "n1",
      raw_object_key: `raw/demo/${p.id}/${cell.result_id}.json.gz`,
      status: "parsed",
      error_code: null,
    },
    cache: { layer: cell.cache_layer ?? "live", hit: cell.cache_layer !== "live", source_result_id: null },
    raw_response: rawExpired ? { format: "markdown", char_count: 0, text: "", normalized_text_offsets: false, excerpt: text.slice(0, 160).trimEnd() + "…" } : { format: "markdown", char_count: text.length, text, normalized_text_offsets: true },
    raw_expired: rawExpired,
    entities: rawExpired ? entities.map((e) => ({ ...e, occurrences: [], sentiment: { ...e.sentiment, evidence_char_start: null, evidence_char_end: null } })) : entities,
    citations,
    metrics: {
      scoring_version: "v1",
      brand_present: cell.brand_present,
      brand_rank_position: cell.brand_rank_position,
      share_of_voice: cell.sov,
      citation_count: citations.length,
      owned_citation_count: owned,
      citation_share: citations.length ? owned / citations.length : null,
      sentiment_label: cell.sentiment_label,
      sentiment_score: cell.brand_present ? (brand.sentiment === "positive" ? 0.72 : brand.sentiment === "negative" ? -0.55 : 0.05) : null,
    },
    highlight_map: rawExpired ? [] : highlights,
    // The API stores a refused/empty answer as brand_present=false with this flag; one in nine demo absences mimics it (flag only, so the matrix is unchanged).
    flags: cell.brand_present ? [] : hash(`refuse|${prompt.id}|${engine}`) % 9 === 0 ? ["engine_refused_to_answer"] : ["brand_absent"],
  };
}
