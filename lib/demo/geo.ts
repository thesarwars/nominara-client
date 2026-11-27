/**
 * DEMO ONLY. GEO Insights (product-spec §16, scoring-models §10, aux-and-geo-analysis §6–§9):
 * the digest, the seven analyses with a slug, and the alignment session. Numbers derive from the
 * project's profile and the same matrix cells the Prompts section shows, so views agree.
 */
import { ENTITY_NODE_LABEL } from "@/lib/api/geo-detail";
import type { EntityNodeKey, EntityNodeStatus, GeoAnalysis, GeoDivergenceDetail, GeoEntityDetail, GeoSentimentDetail, GeoStructureDetail, GeoTopicsDetail } from "@/lib/api/pending";
import type { GeoAction, GeoAlignment, GeoAlignmentOpened, GeoAlignmentPatch, GeoAlignmentTargets, GeoAnalysisSummary, GeoDigest, GeoSlug, Lever } from "@/lib/api/contract";
import { PLAN_ENGINES, type Tier } from "./plans";
import { cellFor, promptsOf, uuidFrom } from "./prompts";
import { sourceIndex } from "./sources";
import { clamp, DAY, hash, rng } from "./random";
import type { DemoProject } from "./state";
import { tasksOf } from "./tasks";

const RICH_N = 120;
const ORDER: GeoSlug[] = ["alignment", "entity", "structure", "divergence", "topics", "sentiment", "freshness"];
const META: Record<GeoSlug, { code: GeoAnalysisSummary["code"]; title: string; minimum: string }> = {
  alignment: { code: "A1", title: "Semantic alignment", minimum: "8 cited passages per topic cluster; below that, only the top 3 recommendations are shown." },
  entity: { code: "A2", title: "Entity readiness", minimum: "A brand name engines can tell apart; a high disambiguation risk withholds the score." },
  structure: { code: "A3", title: "Answer structure", minimum: "30 parsed answers in the window." },
  divergence: { code: "A4", title: "Cross-engine divergence", minimum: "10 prompts answered live by at least 2 engines." },
  topics: { code: "A5", title: "Topical authority", minimum: "30 parsed answers across at least 2 topics." },
  sentiment: { code: "A6", title: "Sentiment drivers", minimum: "30 mentions of the brand in the window." },
  freshness: { code: "A7", title: "Freshness & decay", minimum: "2 months of history. Built; enabled after launch." },
};

const CATEGORY_NODES: Record<string, { phrase: string; node_type: string; ratio: number; severity: "critical" | "high" | "medium"; gain: number; domain: string; snippet: string }[]> = {
  "hubspot-crm": [
    { phrase: "SOC 2 Type II", node_type: "compliance", ratio: 0.72, severity: "critical", gain: 0.061, domain: "g2.com", snippet: "Buyers in this category filter heavily on SOC 2 Type II attestation before a demo." },
    { phrase: "usage-based billing", node_type: "pricing_term", ratio: 0.61, severity: "high", gain: 0.034, domain: "reddit.com", snippet: "We moved off per-seat because usage-based billing fit a seasonal team better." },
    { phrase: "99.9% uptime SLA", node_type: "metric", ratio: 0.44, severity: "high", gain: 0.029, domain: "capterra.com", snippet: "Enterprise plans should state a 99.9% uptime SLA with service credits." },
    { phrase: "role-based permissions", node_type: "capability", ratio: 0.38, severity: "medium", gain: 0.018, domain: "g2.com", snippet: "Role-based permissions let a 50-rep team keep pipeline views separate." },
    { phrase: "sandbox environment", node_type: "capability", ratio: 0.33, severity: "medium", gain: 0.012, domain: "techcrunch.com", snippet: "A sandbox environment is now table stakes for enterprise rollouts." },
  ],
  "stripe-payments": [
    { phrase: "PCI DSS Level 1", node_type: "compliance", ratio: 0.81, severity: "critical", gain: 0.044, domain: "g2.com", snippet: "Every shortlisted processor is PCI DSS Level 1 certified." },
    { phrase: "interchange-plus pricing", node_type: "pricing_term", ratio: 0.52, severity: "high", gain: 0.031, domain: "reddit.com", snippet: "At volume, ask for interchange-plus pricing instead of a blended rate." },
    { phrase: "payout speed", node_type: "metric", ratio: 0.41, severity: "high", gain: 0.022, domain: "capterra.com", snippet: "Payout speed is the first thing marketplace sellers compare." },
    { phrase: "local payment methods", node_type: "capability", ratio: 0.36, severity: "medium", gain: 0.015, domain: "techcrunch.com", snippet: "Local payment methods decide conversion outside the US." },
  ],
  "zendesk-service-hub": [
    { phrase: "AI agent resolution rate", node_type: "metric", ratio: 0.58, severity: "high", gain: 0.039, domain: "g2.com", snippet: "Vendors now publish an AI agent resolution rate on the pricing page." },
    { phrase: "omnichannel inbox", node_type: "capability", ratio: 0.49, severity: "high", gain: 0.027, domain: "reddit.com", snippet: "An omnichannel inbox was the reason we switched." },
    { phrase: "HIPAA", node_type: "compliance", ratio: 0.34, severity: "medium", gain: 0.019, domain: "capterra.com", snippet: "Healthcare teams need HIPAA support documented, not promised." },
    { phrase: "SLA policies", node_type: "capability", ratio: 0.31, severity: "medium", gain: 0.011, domain: "techcrunch.com", snippet: "SLA policies per queue keep enterprise tickets on time." },
  ],
};

const SOURCE_MD = (name: string) => `# ${name}

## Overview
${name} gives growing teams one place to manage their customers. Our platform is easy to use, fast and built to scale with you, so your team can focus on what matters. Thousands of companies trust our platform every day to keep their work organised and their customers happy.

## Reporting
Powerful reporting helps you understand what is working. Build dashboards, track goals and share results with your leadership team. Reporting is flexible and fast, and it grows with your business as your needs change over time.

## Integrations
Connect the tools you already use. Hundreds of integrations are available in our marketplace, and our open API lets developers build what they need.

## Pricing
Start free and upgrade when you are ready. Paid plans unlock more features for larger teams.
`;

const REVIEW = new Set(["compliance", "metric", "pricing_term"]);

function rich(p: DemoProject) {
  return (p.profile?.n ?? 0) >= RICH_N;
}

function evidence(p: DemoProject, slug: GeoSlug): GeoAnalysisSummary["evidence"] {
  const passages = slug === "alignment" || slug === "structure" || slug === "sentiment" ? (rich(p) ? 25 : 6) : null;
  return { passages, cells: p.profile?.n ?? 0, window_days: slug === "alignment" ? 90 : 30 };
}

/** A task created from this action is found again by its title, so the control turns into "View task". */
function taskFor(p: Ext, title: string): string | null {
  return tasksOf(p).find((t) => t.title === title)?.task_id ?? null;
}

function action(p: Ext, label: string, task_title: string | null, href: string | null = null, engines: string[] = []): GeoAction {
  return { label, task_title, task_id: task_title ? taskFor(p, task_title) : null, href, engines };
}

function nodes(p: DemoProject) {
  return CATEGORY_NODES[p.slug] ?? CATEGORY_NODES["hubspot-crm"]!;
}

function pagesOf(p: DemoProject) {
  const paths = ["/products", "/pricing", "/integrations"];
  return p.topics.slice(0, 3).map((t, i) => {
    const r = rng(hash(`${p.id}|align|${t.topic_id}`));
    const alignment = i === 0 ? (rich(p) ? 0.612 : 0.58) : Math.round((0.66 + r() * 0.12) * 1000) / 1000;
    return {
      target_url: `https://${p.rootDomain}${paths[i]}${i === 0 && p.slug === "hubspot-crm" ? "/crm" : ""}`,
      cluster_id: uuidFrom(p.id, "cluster", t.topic_id),
      cluster_label: t.label,
      alignment,
      target_band: [0.74, 0.86] as [number, number],
      percentile: Math.round(clamp((alignment - 0.55) * 300, 4, 96)),
      coverage_ratio: Math.round((Math.round(clamp(alignment - 0.11 + r() * 0.08, 0.2, 0.95) * 18) / 18) * 1000) / 1000,
    };
  });
}

// ── A2 ──────────────────────────────────────────────────────────────────────────────────────────
const NODE_WEIGHTS: { key: EntityNodeKey; weight: number }[] = [
  { key: "wikidata", weight: 0.22 },
  { key: "wikipedia", weight: 0.14 },
  { key: "g2_or_capterra", weight: 0.18 },
  { key: "crunchbase", weight: 0.1 },
  { key: "linkedin", weight: 0.08 },
  { key: "github", weight: 0.08 },
  { key: "category_directory", weight: 0.2 },
];
const PRESENCE = { unchecked: 0, absent: 0, thin: 0.6, complete: 1 } as const;

/** Built in the shape api/src/lib/geo/entity.ts `buildEntity` returns, so the demo and the API take one render path. */
function entityDetail(p: DemoProject): GeoEntityDetail {
  const status: Record<string, EntityNodeStatus> =
    p.slug === "stripe-payments"
      ? { wikidata: "complete", wikipedia: "complete", g2_or_capterra: "complete", crunchbase: "complete", linkedin: "complete", github: "complete", category_directory: "thin" }
      : p.slug === "zendesk-service-hub"
        ? { wikidata: "thin", wikipedia: "complete", g2_or_capterra: "complete", crunchbase: "thin", linkedin: "complete", github: "absent", category_directory: "absent" }
        : { wikidata: "absent", wikipedia: "complete", g2_or_capterra: "absent", crunchbase: "thin", linkedin: "complete", github: "complete", category_directory: "complete" };
  const present = NODE_WEIGHTS.filter((n) => status[n.key] === "complete" || status[n.key] === "thin");
  const linked = new Set(present.slice(0, p.slug === "stripe-payments" ? 5 : 2).map((n) => n.key));
  const nodes = NODE_WEIGHTS.map((n) => {
    const st = status[n.key] ?? "absent";
    const label = ENTITY_NODE_LABEL[n.key];
    const isPresent = st === "complete" || st === "thin";
    const linkGap = isPresent && !linked.has(n.key);
    return {
      node: n.key,
      weight: n.weight,
      status: st,
      presence: PRESENCE[st],
      url: isPresent ? `${n.key === "g2_or_capterra" ? "g2.com/products" : n.key + ".org"}/${p.slug}` : null,
      missing_fields: st === "thin" ? ["description", "logo", "founding date", "official site"] : [],
      in_brand_sameas: isPresent && linked.has(n.key),
      link_gap: linkGap,
      fix_path:
        st === "thin"
          ? "Add the missing core fields: description, logo, founding date, official site."
          : st === "absent"
            ? n.key === "g2_or_capterra"
              ? "Claim the vendor profile and complete it."
              : `Create a ${label} entry with sourced statements.`
            : linkGap
              ? `Add the ${label} profile to the sameAs list in your own schema.`
              : null,
    };
  });
  const sameAsCov = present.length ? linked.size / present.length : null;
  const score = Math.round(100 * (0.75 * nodes.reduce((a, n) => a + n.weight * n.presence, 0) + 0.25 * (sameAsCov ?? 0)));
  const comps = p.competitors.map((c, i) => ({ name: c.name, is_brand: false, passages: 0, rate: Math.round((0.62 + ((hash(c.name) % 30) / 100) - i * 0.04) * 100) / 100 }));
  const CATEGORY_PASSAGES = 25;
  return {
    slug: "entity",
    nodes,
    sameas_coverage: sameAsCov === null ? null : Math.round(sameAsCov * 10000) / 10000,
    authority: { score, suppressed: false, reason: null },
    disambiguation: { risk: 0.02, level: "low", name_matches: 60, not_about_brand: 1, unjudged: 0, minimum_matches: 30 },
    cooccurrence: {
      sufficient: true,
      reason: null,
      terms: [],
      category_passages: CATEGORY_PASSAGES,
      entities: [{ name: p.name, is_brand: true, passages: 0, rate: p.slug === "stripe-payments" ? 0.84 : 0.71 }, ...comps].map((e) => ({ ...e, passages: Math.round((e.rate ?? 0) * CATEGORY_PASSAGES) })),
    },
  };
}

// ── A3 ──────────────────────────────────────────────────────────────────────────────────────────
function structureDetail(p: DemoProject): GeoStructureDetail {
  const total = p.profile?.n ?? 0;
  const mix = [0.46, 0.28, 0.12, 0.09, 0.05];
  const forms = (["comparison_table", "ranked_list", "single_recommendation", "neutral_enumeration", "narrative"] as const).map((form, i) => ({ form, count: Math.round(total * mix[i]!) }));
  return {
    slug: "structure",
    forms,
    total,
    // The API serves `[]` when no page crawl exists; the demo models the crawled case for one project and the uncrawled one for the rest.
    page_forms: p.slug === "stripe-payments" ? ["comparison table", "spec list"] : [],
    position: [
      { cls: "recommendation", share: 0.41, prior: 0.47 },
      { cls: "ranked", share: 0.22, prior: 0.21 },
      { cls: "also_consider", share: 0.28, prior: 0.24 },
      { cls: "caveat", share: 0.09, prior: 0.08 },
    ],
    template: p.slug === "stripe-payments" ? null : "| Capability | Value | Notes |\n|---|---|---|\n| Reporting |  |  |\n| Integrations |  |  |\n| Pricing |  |  |\n",
    rationale: p.slug === "stripe-payments" ? null : "46% of answers in this category are comparison tables; extractive engines lift table rows verbatim. Your own page has not been crawled, so whether it has one is not measured yet.",
  };
}

// ── A4 ──────────────────────────────────────────────────────────────────────────────────────────
const OUTCOME = (present: boolean | null, rank: number | null) => (!present ? 0 : rank === 1 ? 1 : rank !== null && rank <= 3 ? 0.7 : 0.4);
const AFFINITY: Record<string, [string, number][]> = {
  perplexity: [["vendor docs", 0.38], ["review marketplace", 0.22], ["news", 0.2], ["community", 0.2]],
  chatgpt: [["review marketplace", 0.41], ["community", 0.34], ["news", 0.15], ["vendor docs", 0.1]],
  google_aio: [["vendor docs", 0.31], ["news", 0.27], ["review marketplace", 0.24], ["community", 0.18]],
  google_ai_mode: [["review marketplace", 0.33], ["vendor docs", 0.29], ["news", 0.22], ["community", 0.16]],
  gemini: [["news", 0.34], ["vendor docs", 0.3], ["review marketplace", 0.2], ["community", 0.16]],
  claude: [["vendor docs", 0.36], ["encyclopedic", 0.26], ["news", 0.22], ["community", 0.16]],
};

function divergenceDetail(p: DemoProject, plan: Tier): GeoDivergenceDetail {
  const engines = PLAN_ENGINES[plan].filter((e) => p.profile?.engines[e]);
  const idx = sourceIndex(p, "30d").domains;
  const absent = idx.filter((d) => d.brand_present === false && d.seedable).map((d) => d.domain);
  const rows = promptsOf(p)
    // Like the API (owner decision 7), a prompt whose stability was never measured is excluded, not scored as 1.
    .filter((x) => x.status === "active" && x.stability_score !== null)
    .map((x) => {
      const stability = x.stability_score!;
      const cells = engines.map((e) => ({ e, c: cellFor(p, x, e, "30d") }));
      const live = cells.filter(({ c }) => c.status === "parsed");
      const outcomes = live.map(({ e, c }) => ({ engine: e, outcome: OUTCOME(c.brand_present, c.brand_rank_position) }));
      const sorted = [...outcomes].sort((a, b) => b.outcome - a.outcome);
      const spread = live.length >= 2 ? sorted[0]!.outcome - sorted.at(-1)!.outcome : 0;
      return { x, live: live.length, divergence: Math.round(spread * stability * 100) / 100, winner: sorted[0]?.engine ?? "", loser: sorted.at(-1)?.engine ?? "" };
    })
    .filter((r) => r.live >= 2);
  const mean = rows.length ? rows.reduce((a, r) => a + r.divergence, 0) / rows.length : null;
  const top = rows.filter((r) => r.divergence >= 0.5).sort((a, b) => b.divergence - a.divergence);
  return {
    slug: "divergence",
    project_divergence: mean === null ? null : Math.round(mean * 100) / 100,
    qualifying_prompts: rows.length,
    prompts: top.map((r) => ({
      prompt_id: r.x.id,
      divergence: r.divergence,
      stability_score: r.x.stability_score!,
      winning_engine: r.winner,
      losing_engine: r.loser,
      missing_domains: absent.slice(0, 2).map((domain, i) => ({ domain, context_weight: Math.round((1 - i * 0.25) * 100) / 100 })),
    })),
    affinity: engines.map((engine) => ({ engine, answers: p.profile?.n ?? 0, source_classes: (AFFINITY[engine] ?? []).map(([source_class, share]) => ({ source_class, share })) })),
  };
}

// ── A5 ──────────────────────────────────────────────────────────────────────────────────────────
const INTENT = [1, 0.7, 0.7, 1, 0.4];

function topicsDetail(p: DemoProject, plan: Tier): GeoTopicsDetail {
  const engines = PLAN_ENGINES[plan].filter((e) => p.profile?.engines[e]);
  const topics = p.topics.map((t, i) => {
    const r = rng(hash(`${p.id}|topic|${t.topic_id}`));
    const cells = engines.map((e) => clamp((p.profile?.engines[e]?.score ?? 50) + (r() - 0.5) * 30, 5, 98));
    const brandAuth = Math.round((cells.reduce((a, v) => a + v, 0) / Math.max(cells.length, 1))) / 100;
    const rival = p.competitors[i % Math.max(p.competitors.length, 1)];
    const rivalAuth = rival ? Math.round(clamp(rival.base + (r() - 0.4) * 22, 0, 100)) / 100 : 0;
    const achievability = Math.round(clamp(1 - (0.74 - (0.5 + r() * 0.2)) / 0.3, 0, 1) * 100) / 100;
    const brand = { entity_type: "brand" as const, entity_label: p.name, sov: brandAuth, presence_rate: brandAuth, authority: brandAuth };
    const rivalEntity = rival ? { entity_type: "competitor" as const, entity_label: rival.name, sov: rivalAuth, presence_rate: rivalAuth, authority: rivalAuth } : null;
    const brandLeads = !rivalEntity || brandAuth >= rivalAuth;
    const intent = INTENT[i % INTENT.length]!;
    const margin = rivalEntity ? Math.abs(brandAuth - rivalAuth) : 0;
    const recommended = !brandLeads && achievability >= 0.5;
    return {
      cluster_id: t.topic_id,
      label: t.label,
      answers: t.prompt_count * 4,
      commercial_intent: intent,
      owner: brandLeads ? brand : rivalEntity!,
      brand_authority: brandAuth,
      authorities: rivalEntity ? [brand, rivalEntity] : [brand],
      achievability,
      gap_priority: brandLeads ? 0 : Math.round(intent * margin * achievability * 1000) / 1000,
      recommended,
      not_recommended_reason: !brandLeads && !recommended ? "Your content has no realistic basis to win this topic yet." : null,
    };
  });
  const gaps = topics
    .filter((t) => t.recommended)
    .sort((a, b) => b.gap_priority - a.gap_priority)
    .map((t) => ({
      cluster_id: t.cluster_id,
      label: t.label,
      required_concepts: nodes(p).slice(0, 2).map((n) => ({ phrase: n.phrase, node_type: n.node_type, corpus_doc_ratio: n.ratio })),
      structure: "comparison section",
    }));
  return { slug: "topics", topics, gaps };
}

/** The A5 owner per topic, shared with the Prompts topic chips so both views agree. */
export function topicLeaders(p: DemoProject, plan: Tier): Map<string, { label: string; is_brand: boolean }> {
  return new Map(topicsDetail(p, plan).topics.map((t) => [t.cluster_id, { label: t.owner.entity_label, is_brand: t.owner.entity_type === "brand" }]));
}

// ── A6 ──────────────────────────────────────────────────────────────────────────────────────────
function sentimentDetail(p: DemoProject): GeoSentimentDetail {
  const thread = { slot_index: 0, domain: "reddit.com", url: "https://reddit.com/r/sales/comments/1abcd" };
  const captured_at = new Date().toISOString();
  const mentions: GeoSentimentDetail["mentions"] = [
    { result_id: "m1", engine: "chatgpt", captured_at, label: "negative", evidence_text: `${p.name} can slow down noticeably once you pass a few hundred users.`, cues: ["slow down", "noticeably"], reason: "performance_caveat", citation: thread },
    { result_id: "m2", engine: "perplexity", captured_at, label: "negative", evidence_text: `Several teams report ${p.name} reports lag on large datasets.`, cues: ["lag"], reason: "performance_caveat", citation: thread },
    { result_id: "m3", engine: "chatgpt", captured_at, label: "neutral", evidence_text: `${p.name} works, though some users mention performance at scale.`, cues: ["though", "performance at scale"], reason: "performance_caveat", citation: thread },
    { result_id: "m4", engine: "google_aio", captured_at, label: "negative", evidence_text: `Pricing for ${p.name} climbs quickly as you add seats.`, cues: ["climbs quickly"], reason: "pricing_concern", citation: { slot_index: 1, domain: "g2.com", url: "https://g2.com/products/reviews" } },
    { result_id: "m5", engine: "gemini", captured_at, label: "negative", evidence_text: null, cues: [], reason: null, citation: null },
  ];
  return {
    slug: "sentiment",
    brand_mentions: 40,
    non_positive_mentions: 5,
    unattributed_mentions: 1,
    mentions,
    clusters: [{ domain: thread.domain, mention_count: 3, engine_count: 2, engines: ["chatgpt", "perplexity"], reasons: ["performance_caveat"] }],
    factual_error_reason: "Whether a claim is a factual error is not judged here: that needs the brand's own verified facts, which this analysis does not hold.",
    threshold: { cells: 120, negative_cells: 4, negative_cell_rate: 0.034, rate_threshold: 0.05, min_cells: 30 },
  };
}

// ── analyses ────────────────────────────────────────────────────────────────────────────────────
export function geoAnalysis(p: Ext, plan: Tier, slug: GeoSlug): GeoAnalysis {
  const m = META[slug];
  const base = { slug, code: m.code, title: m.title, evidence: evidence(p, slug), minimum: m.minimum, needs: null, lever_rank: null } as const;
  const none = (status: GeoAnalysisSummary["status"]): GeoAnalysis => ({ summary: { ...base, status, headline: null, score: null, verdict: null }, detail: slug === "freshness" ? { slug } : null, actions: [] });
  if (!p.profile) return none("insufficient");
  if (slug === "freshness") return none("post_launch");
  const thin = !rich(p);
  const lever = (n: number | null) => (thin ? null : n);
  const comp = p.competitors[0]?.name ?? "the leader";

  switch (slug) {
    case "alignment": {
      const pages = pagesOf(p);
      const first = pages[0]!;
      return {
        summary: { ...base, status: thin ? "low_confidence" : "ready", headline: `${new URL(first.target_url).pathname} — target ${first.target_band[0]}–${first.target_band[1]}, p${first.percentile} of cited docs`, score: first.alignment, verdict: "action", lever_rank: lever(2) },
        detail: { slug, pages, centroid: { passages: thin ? 6 : 25, domains: ["g2.com", "reddit.com", "capterra.com", "techcrunch.com"] } },
        actions: [action(p, "Create concept-gap task", `Close the concept gap on ${new URL(first.target_url).pathname}`)],
      };
    }
    case "entity": {
      const d = entityDetail(p);
      const label = (k: EntityNodeKey) => ENTITY_NODE_LABEL[k];
      const missing = d.nodes.filter((n) => n.status === "absent");
      const linkGap = d.nodes.some((n) => n.link_gap);
      const present = d.nodes.filter((n) => n.status === "complete" || n.status === "thin").length;
      const linked = d.nodes.filter((n) => n.in_brand_sameas).length;
      return {
        summary: { ...base, status: "ready", headline: missing.length ? `${missing.map((n) => label(n.node)).join(" and ")} missing · sameAs ${linked} of ${present}` : `Present on every authoritative node · sameAs ${linked} of ${present}`, score: d.authority.suppressed ? null : d.authority.score, verdict: missing.length || linkGap ? "action" : "no_action", lever_rank: lever(p.slug === "stripe-payments" ? null : 4) },
        detail: d,
        actions: [
          ...(linkGap ? [action(p, "Fix sameAs", null, "aux?finding=AUX-R-034")] : []),
          ...missing.map((n) => (n.node === "g2_or_capterra" ? action(p, "G2 profile playbook", null, "sources?playbook=g2.com") : action(p, `Create ${label(n.node)} entry`, `Create a ${label(n.node)} entry for ${p.name}`))),
        ],
      };
    }
    case "structure": {
      const d = structureDetail(p);
      const dom = d.forms[0]!;
      return {
        summary: { ...base, status: thin ? "insufficient" : "ready", headline: thin ? null : `Dominant form: comparison table (${dom.count}/${d.total}) · your page: ${d.page_forms.join(", ")}`, score: null, verdict: thin ? null : d.template ? "action" : "no_action", lever_rank: lever(d.template ? 3 : null) },
        detail: thin ? null : d,
        actions: thin || !d.template ? [] : [action(p, "Add comparison table", `Add a capability comparison table to ${p.rootDomain}`)],
      };
    }
    case "divergence": {
      if (thin) return none("insufficient");
      const d = divergenceDetail(p, plan);
      const top = d.prompts[0];
      const high = d.project_divergence !== null && d.project_divergence >= 0.45 && d.qualifying_prompts >= 10;
      const loser = top?.losing_engine ?? "chatgpt";
      return {
        summary: { ...base, status: d.qualifying_prompts >= 10 ? "ready" : "insufficient", headline: top ? `${d.prompts.length} prompts where one engine recommends you and another omits you` : "Engines broadly agree about you", score: d.project_divergence, verdict: d.prompts.length ? "action" : "no_action", lever_rank: lever(high || d.prompts.length ? 1 : null) },
        detail: d,
        actions: d.prompts.length
          ? [action(p, "Create G2 profile task", `Create a G2 profile — ${loser === "chatgpt" ? "ChatGPT" : loser} cites G2 and you're absent`, null, [loser]), action(p, "Reddit seeding playbook", null, "sources?playbook=reddit.com", [loser])]
          : [],
      };
    }
    case "topics": {
      const d = topicsDetail(p, plan);
      const brandOwns = (t: GeoTopicsDetail["topics"][number]) => t.owner.entity_type === "brand";
      const owned = d.topics.filter(brandOwns).sort((a, b) => b.commercial_intent - a.commercial_intent)[0];
      const lostTo = d.topics.find((t) => !brandOwns(t));
      return {
        summary: { ...base, status: "ready", headline: [owned ? `You own ${owned.label}` : null, lostTo ? `${lostTo.owner.entity_label} owns ${lostTo.label}` : null].filter(Boolean).join(" · ") || null, score: null, verdict: d.gaps.length ? "action" : "no_action", lever_rank: lever(d.gaps.length ? 5 : null) },
        detail: d,
        actions: d.gaps.map((g) => action(p, `Plan ${g.label} content`, `Plan content for “${g.label}” against ${comp}`)),
      };
    }
    case "sentiment": {
      if (thin) return none("insufficient");
      const d = sentimentDetail(p);
      const c = d.clusters[0]!;
      return {
        summary: { ...base, status: "ready", headline: `${c.mention_count} of ${d.non_positive_mentions} non-positive mentions trace to one ${c.domain} thread`, score: null, verdict: "action", lever_rank: lever(6) },
        detail: d,
        actions: [
          action(p, "Respond in the thread", null, "sources?playbook=reddit.com", c.engines),
          action(p, "Address the performance caveat", `Publish scale benchmarks answering the performance caveat`),
        ],
      };
    }
  }
}

export function geoDigest(p: Ext, plan: Tier): GeoDigest {
  if (!p.profile) {
    const days = Math.floor((Date.now() - p.createdAt) / DAY);
    return { sufficient: false, needs: `GEO Insights need 14 days of answers before they rank levers. This project has ${Math.max(days, 0)}.`, levers: [], evidence: { passages: 0, cells: 0 }, analyses: [] };
  }
  const analyses = ORDER.map((s) => geoAnalysis(p, plan, s).summary);
  const ranked = analyses.filter((a) => a.lever_rank !== null && a.headline).sort((a, b) => a.lever_rank! - b.lever_rank!);
  const levers: Lever[] = p.profile.levers.length
    ? p.profile.levers
    : ranked.slice(0, 3).map((a, i) => ({ rank: (i + 1) as 1 | 2 | 3, headline: a.headline!, analysis: `${a.code} · ${a.title}`, analysis_href: `geo?analysis=${a.slug}`, task: null }));
  const usable = analyses.some((a) => a.status === "ready");
  return {
    sufficient: usable && levers.length > 0,
    needs: usable && levers.length ? null : `No analysis has enough evidence to rank levers yet. ${analyses.filter((a) => a.status === "insufficient").map((a) => `${a.code} needs ${a.minimum.charAt(0).toLowerCase()}${a.minimum.slice(1)}`).join(" ")}`,
    levers,
    evidence: { passages: rich(p) ? 25 : 6, cells: p.profile.n },
    analyses,
  };
}

// ── alignment session (api-specification §8) ─────────────────────────────────────────────────────
/**
 * What a session has done so far. `reads` counts GETs: the first read after open answers `pending`, so the pending state is
 * reachable in demo mode exactly as it is against the API. A draft is `pending` for one read after it is saved.
 */
type Session = { target_url: string; cluster_id: string; reads: number; draft: string | null; measured: string | null; draftState: "pending" | "ready" | null; patches: number };
type Ext = DemoProject & { alignments?: Map<string, Session> };

const sessions = (p: Ext) => (p.alignments ??= new Map<string, Session>());
export const alignmentIdFor = (p: DemoProject, clusterId: string) => uuidFrom(p.id, "algn", clusterId);

export function alignmentFor(p: Ext, id: string): Session | null {
  return sessions(p).get(id) ?? null;
}

/** Opens (or re-opens) the session for a page and its cluster; null when the pair is not one of this project's analysed pages. */
export function openAlignment(p: Ext, targetUrl: string, clusterId: string): GeoAlignmentOpened | null {
  const page = pagesOf(p).find((x) => x.target_url === targetUrl && x.cluster_id === clusterId);
  if (!page) return null;
  const id = alignmentIdFor(p, page.cluster_id);
  sessions(p).set(id, { target_url: page.target_url, cluster_id: page.cluster_id, reads: 0, draft: null, measured: null, draftState: null, patches: 0 });
  return { session_id: id, status: "pending", poll_url: `/v1/geo/alignment/${id}`, credits_charged: 0 };
}

/** What a project can open an alignment on: its analysed pages, their topics, and the sessions opened so far (GET /geo/alignment/targets). */
export function alignmentTargets(p: Ext): GeoAlignmentTargets {
  const pages = pagesOf(p);
  const thin = !rich(p);
  return {
    project_id: p.id,
    clusters: pages.map((x) => ({ cluster_id: x.cluster_id, label: x.cluster_label, prompt_count: p.topics.find((t) => t.label === x.cluster_label)?.prompt_count ?? 0 })),
    pages: pages.map((x) => ({ target_url: x.target_url, sources: ["project_root" as const] })),
    sessions: [...sessions(p)].map(([session_id, s]) => {
      const a = buildAlignment(p, s, session_id);
      return {
        session_id,
        target_url: s.target_url,
        cluster_id: s.cluster_id,
        status: a.status,
        alignment: a.alignment.current,
        target_band: a.alignment.target_band,
        percentile_vs_cited_docs: a.alignment.percentile_vs_cited_docs,
        coverage_ratio: a.coverage.coverage_ratio,
        updated_at: new Date(p.lastRunAt ?? Date.now()).toISOString(),
      };
    }),
    corpus: { passages: thin ? 6 : 25, domains: ["g2.com", "reddit.com", "capterra.com", "techcrunch.com"] },
    credits_charged: 0,
  };
}

/** One read: settles the analysis (second read on) and a pending draft (the read after it was saved). */
export function readAlignment(p: Ext, id: string): GeoAlignment | null {
  const session = alignmentFor(p, id);
  if (!session) return null;
  session.reads += 1;
  if (session.reads > 1 && session.draftState === "pending" && session.draft !== null) {
    session.draftState = "ready";
    session.measured = session.draft;
  }
  return buildAlignment(p, session, id);
}

/** Stores the draft; `null` is the 409 for a session whose analysis is not final yet. */
export function editAlignment(p: Ext, id: string, draft: string): GeoAlignment | null {
  const session = alignmentFor(p, id);
  if (!session || session.reads < 2) return null;
  session.draft = draft;
  session.draftState = "pending";
  return buildAlignment(p, session, id);
}

type Rec = GeoAlignment["recommendations"][number];
// The two sentences the API serves verbatim as constants (contracts/analytics/geo-alignment.schema.ts).
const ESTIMATE_CAVEAT = "Modeled estimate of embedding proximity to the passages engines cited for these prompts. It is not a measurement of any engine's behaviour and does not predict where, or whether, a page is cited." as const;
const ANTI_FILLER = "Nominara returns phrases, structures, and schema - never generated prose." as const;

function buildAlignment(p: DemoProject, session: Session, id: string): GeoAlignment {
  const page = pagesOf(p).find((x) => x.cluster_id === session.cluster_id)!;
  const status: GeoAlignment["status"] = session.reads < 2 ? "pending" : "ready";
  const thin = !rich(p);
  const text = session.measured ?? SOURCE_MD(p.name);
  const low = text.toLowerCase();
  const recs: Rec[] = nodes(p).map((n, i) => ({
    id: `rec_${n.phrase}`,
    kind: "semantic_node",
    node_id: uuidFrom(p.id, "node", n.phrase),
    node_type: n.node_type as Rec["node_type"],
    phrase: n.phrase,
    // Not rated by the API yet: null, like the served payload. The demo's per-node severity is never sent.
    severity: null,
    corpus_doc_ratio: n.ratio,
    present_in_content: low.includes(n.phrase.toLowerCase()),
    projected_gain: n.gain,
    priority_rank: i + 1,
    guardrail: "phrase_only",
    requires_human_review: REVIEW.has(n.node_type),
    warning: REVIEW.has(n.node_type) ? "Only include if factually accurate for your product." : null,
    evidence: [{ domain: n.domain, url: `https://${n.domain}/${n.domain === "reddit.com" ? "r/sales/comments/1abcd" : "categories/crm"}`, snippet: n.snippet }],
    auto_insert: false,
  }));
  const shown = thin ? recs.filter((r) => (r.priority_rank ?? 99) <= 3) : recs;
  const blend = (list: Rec[]) => list.reduce((a, r, i) => a + (r.projected_gain ?? 0) * 0.85 ** i, 0);
  const current = Math.round((page.alignment + blend(recs.filter((r) => r.present_in_content))) * 1000) / 1000;
  const required = 18;
  const basePresent = Math.round(page.coverage_ratio * required);
  const present = Math.min(required, basePresent + recs.filter((r) => r.present_in_content).length);
  const chunks = text
    .split(/^## /m)
    .slice(1)
    .map((s, i) => {
      const heading = s.split("\n")[0]!.trim();
      const tokens = Math.round(s.split(/\s+/).length * 1.3);
      return { chunk_index: i, heading_path: [p.name, heading], token_count: tokens, alignment: Math.round((current - 0.03 + ((hash(heading) % 60) - 20) / 1000) * 1000) / 1000, weakest: false };
    });
  const weakest = chunks.reduce<(typeof chunks)[number] | null>((w, c) => (!w || (c.alignment ?? 0) < (w.alignment ?? 0) ? c : w), null);
  if (weakest) weakest.weakest = true;
  const caveat = ESTIMATE_CAVEAT;
  const pending = status === "pending";
  return {
    alignment_id: id,
    target_url: page.target_url,
    prompt_cluster: { cluster_id: page.cluster_id, label: page.cluster_label, prompt_count: p.topics.find((t) => t.label === page.cluster_label)?.prompt_count ?? 0, engines: ["chatgpt", "perplexity", "google_aio"] },
    embedding: { model: "demo-embedding", dims: 1536, storage: "halfvec" },
    centroid: { source_passage_count: thin ? 6 : 25, source_domains: ["g2.com", "reddit.com", "capterra.com", "techcrunch.com"], built_at: pending ? null : new Date((p.lastRunAt ?? Date.now()) - 5 * 3_600_000).toISOString() },
    // While pending nothing is final: every figure is absent, never a partial value.
    alignment: pending ? { baseline: null, current: null, target_band: null, percentile_vs_cited_docs: null } : { baseline: page.alignment, current, target_band: page.target_band, percentile_vs_cited_docs: Math.round(clamp((current - 0.55) * 300, 4, 96)) },
    coverage: pending ? { required_nodes: null, present_nodes: null, coverage_ratio: null } : { required_nodes: required, present_nodes: present, coverage_ratio: Math.round((present / required) * 1000) / 1000 },
    content: { chunks: pending ? [] : chunks },
    low_confidence: thin,
    estimate: { method: "additive_blend_estimate", confidence: "modeled", caveat },
    recommendations: pending ? [] : shown,
    projection: pending ? null : { naive_sum: Math.round(shown.reduce((a, r) => a + (r.projected_gain ?? 0), 0) * 1000) / 1000, diminished_sum: Math.round(blend(shown) * 1000) / 1000, diminishing_returns_factor: 0.85, method: "additive_blend_estimate", confidence: "modeled", caveat },
    anti_filler_policy: { generation: "disabled", explanation: ANTI_FILLER },
    status,
    status_reason: null,
    draft_status: session.draftState,
    live_content_md: pending ? null : SOURCE_MD(p.name),
  };
}

/** The patch cut from the measured draft; null when there is none to cut (the API answers 409). */
export function patchAlignment(p: Ext, id: string): GeoAlignmentPatch | null {
  const session = alignmentFor(p, id);
  if (!session || session.draftState !== "ready" || session.measured === null) return null;
  const a = buildAlignment(p, session, id);
  const claims = a.recommendations.filter((r) => r.present_in_content && r.requires_human_review);
  session.patches += 1;
  return {
    patch_id: uuidFrom(id, "patch", session.patches),
    finding_id: null,
    project_id: p.id,
    rule_code: null,
    kind: "markdown",
    target_url: a.target_url,
    content_before_hash: hashOf(SOURCE_MD(p.name)),
    content_after: session.measured,
    unified_diff: null,
    jsonld_blocks: null,
    reversal: null,
    preconditions: [{ kind: "page_hash", value: hashOf(SOURCE_MD(p.name)) }],
    explanation: null,
    derivation: null,
    requires_human_review: claims.length > 0,
    review_reason: claims.length ? `Confirm these are accurate before publishing: ${claims.map((r) => r.phrase).join(", ")}.` : null,
    risk_flags: [],
    page_matches: null,
    earlier_patch_ids: [],
    free: true,
    credits_charged: 0,
    created_at: new Date().toISOString(),
  };
}

function hashOf(s: string) {
  return `sha256:${(hash(s) >>> 0).toString(16).padStart(8, "0")}${(hash(`${s}#`) >>> 0).toString(16).padStart(8, "0")}`;
}
