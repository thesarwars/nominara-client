/**
 * DEMO ONLY. GEO Insights (product-spec §16, scoring-models §10, aux-and-geo-analysis §6–§9):
 * the digest, the seven analyses with a slug, and the alignment session. Numbers derive from the
 * project's profile and the same matrix cells the Prompts section shows, so views agree.
 */
import type { GeoAnalysis, GeoDetail } from "@/lib/api/pending";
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
const NODE_WEIGHTS = [
  { key: "wikidata", label: "Wikidata", weight: 0.22 },
  { key: "wikipedia", label: "Wikipedia", weight: 0.14 },
  { key: "g2_or_capterra", label: "G2 / Capterra", weight: 0.18 },
  { key: "crunchbase", label: "Crunchbase", weight: 0.1 },
  { key: "linkedin", label: "LinkedIn", weight: 0.08 },
  { key: "github", label: "GitHub", weight: 0.08 },
  { key: "category_directory", label: "Category directory", weight: 0.2 },
];
const PRESENCE = { absent: 0, incomplete: 0.6, complete: 1 } as const;

function entityDetail(p: DemoProject): Extract<GeoDetail, { slug: "entity" }> {
  const status: Record<string, keyof typeof PRESENCE> =
    p.slug === "stripe-payments"
      ? { wikidata: "complete", wikipedia: "complete", g2_or_capterra: "complete", crunchbase: "complete", linkedin: "complete", github: "complete", category_directory: "incomplete" }
      : p.slug === "zendesk-service-hub"
        ? { wikidata: "incomplete", wikipedia: "complete", g2_or_capterra: "complete", crunchbase: "incomplete", linkedin: "complete", github: "absent", category_directory: "absent" }
        : { wikidata: "absent", wikipedia: "complete", g2_or_capterra: "absent", crunchbase: "incomplete", linkedin: "complete", github: "complete", category_directory: "complete" };
  const list = NODE_WEIGHTS.map((n) => ({
    ...n,
    status: status[n.key] ?? "absent",
    url: status[n.key] === "absent" ? null : `${n.key === "g2_or_capterra" ? "g2.com/products" : n.key + ".org"}/${p.slug}`,
    fix:
      status[n.key] === "complete"
        ? "Complete — keep it current."
        : status[n.key] === "incomplete"
          ? "Add the missing core fields: description, logo, founding date, official site."
          : n.key === "g2_or_capterra"
            ? "Claim the vendor profile and complete it."
            : `Create a ${n.label} entry with sourced statements.`,
  }));
  const present = list.filter((n) => n.status !== "absent");
  const linked = Math.min(present.length, p.slug === "stripe-payments" ? 5 : 2);
  const sameAsCov = present.length ? linked / present.length : 0;
  const score = Math.round(100 * (0.75 * list.reduce((a, n) => a + n.weight * PRESENCE[n.status], 0) + 0.25 * sameAsCov));
  const comps = p.competitors.map((c, i) => ({ label: c.name, value: Math.round((0.62 + ((hash(c.name) % 30) / 100) - i * 0.04) * 100) / 100, is_brand: false }));
  return {
    slug: "entity",
    score,
    nodes: list,
    same_as: { present: linked, total: present.length, missing: present.slice(linked).map((n) => n.label), finding_href: linked < present.length ? "aux?finding=AUX-R-034" : null },
    disambiguation: { risk: "low", ratio: 0.02 },
    cooccurrence: [{ label: p.name, value: p.slug === "stripe-payments" ? 0.84 : 0.71, is_brand: true }, ...comps],
  };
}

// ── A3 ──────────────────────────────────────────────────────────────────────────────────────────
function structureDetail(p: DemoProject): Extract<GeoDetail, { slug: "structure" }> {
  const total = p.profile?.n ?? 0;
  const mix = [0.46, 0.28, 0.12, 0.09, 0.05];
  const forms = (["comparison_table", "ranked_list", "single_recommendation", "neutral_enumeration", "narrative"] as const).map((form, i) => ({ form, count: Math.round(total * mix[i]!) }));
  return {
    slug: "structure",
    forms,
    total,
    page_forms: p.slug === "stripe-payments" ? ["comparison table", "spec list"] : ["prose only"],
    position: [
      { cls: "recommendation", share: 0.41, prior: 0.47 },
      { cls: "ranked", share: 0.22, prior: 0.21 },
      { cls: "also_consider", share: 0.28, prior: 0.24 },
      { cls: "caveat", share: 0.09, prior: 0.08 },
    ],
    template: p.slug === "stripe-payments" ? null : "| Capability | Value | Notes |\n|---|---|---|\n| Reporting |  |  |\n| Integrations |  |  |\n| Pricing |  |  |\n",
    rationale: p.slug === "stripe-payments" ? null : "46% of answers in this category are comparison tables; extractive engines lift table rows verbatim. Your page has none.",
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

function divergenceDetail(p: DemoProject, plan: Tier): Extract<GeoDetail, { slug: "divergence" }> {
  const engines = PLAN_ENGINES[plan].filter((e) => p.profile?.engines[e]);
  const idx = sourceIndex(p, "30d").domains;
  const present = idx.filter((d) => d.brand_present).map((d) => d.domain);
  const absent = idx.filter((d) => d.brand_present === false && d.seedable).map((d) => d.domain);
  const rows = promptsOf(p)
    .filter((x) => x.status === "active")
    .map((x) => {
      const cells = engines.map((e) => ({ e, c: cellFor(p, x, e, "30d") }));
      const live = cells.filter(({ c }) => c.status === "parsed");
      const outcomes = live.map(({ e, c }) => ({ engine: e, outcome: OUTCOME(c.brand_present, c.brand_rank_position) }));
      const sorted = [...outcomes].sort((a, b) => b.outcome - a.outcome);
      const spread = live.length >= 2 ? sorted[0]!.outcome - sorted.at(-1)!.outcome : 0;
      return { x, outcomes, live: live.length, divergence: Math.round(spread * (x.stability_score ?? 1) * 100) / 100, winner: sorted[0]?.engine ?? "", loser: sorted.at(-1)?.engine ?? "" };
    })
    .filter((r) => r.live >= 2);
  const mean = rows.length ? rows.reduce((a, r) => a + r.divergence, 0) / rows.length : 0;
  const top = rows.filter((r) => r.divergence >= 0.5).sort((a, b) => b.divergence - a.divergence);
  return {
    slug: "divergence",
    project_divergence: Math.round(mean * 100) / 100,
    qualifying_prompts: rows.length,
    prompts: top.map((r) => ({
      prompt_id: r.x.id,
      text: r.x.text,
      divergence: r.divergence,
      outcomes: r.outcomes,
      winner: r.winner,
      loser: r.loser,
      winner_domains: [p.rootDomain, ...present.slice(0, 1)].map((domain) => ({ domain, brand_present: true })),
      loser_domains: absent.slice(0, 2).map((domain) => ({ domain, brand_present: false })),
    })),
    affinity: engines.map((engine) => ({ engine, classes: (AFFINITY[engine] ?? []).map(([source_class, share]) => ({ source_class, share })) })),
  };
}

// ── A5 ──────────────────────────────────────────────────────────────────────────────────────────
const INTENT = [1, 0.7, 0.7, 1, 0.4];

function topicsDetail(p: DemoProject, plan: Tier): Extract<GeoDetail, { slug: "topics" }> {
  const engines = PLAN_ENGINES[plan].filter((e) => p.profile?.engines[e]);
  const rows = p.topics.map((t, i) => {
    const r = rng(hash(`${p.id}|topic|${t.topic_id}`));
    const cells = Object.fromEntries(engines.map((e) => [e, Math.round(clamp((p.profile?.engines[e]?.score ?? 50) + (r() - 0.5) * 30, 5, 98))]));
    const brand = Object.values(cells).reduce((a, v) => a + v, 0) / Math.max(engines.length, 1);
    const rival = p.competitors[i % Math.max(p.competitors.length, 1)];
    const rivalScore = rival ? rival.base + (r() - 0.4) * 22 : 0;
    const brandLeads = brand >= rivalScore;
    return {
      topic_id: t.topic_id,
      label: t.label,
      intent_weight: INTENT[i % INTENT.length]!,
      cells,
      leader: brandLeads || !rival ? { label: p.name, is_brand: true } : { label: rival.name, is_brand: false },
      margin: Math.round(Math.abs(brand - rivalScore)) / 100,
      achievability: Math.round(clamp(1 - (0.74 - (0.5 + r() * 0.2)) / 0.3, 0, 1) * 100) / 100,
    };
  });
  const lost = rows.filter((r) => !r.leader.is_brand);
  const gaps = lost
    .filter((r) => r.achievability >= 0.5)
    .map((r) => ({
      topic_id: r.topic_id,
      label: r.label,
      gap_priority: Math.round(r.intent_weight * r.margin * r.achievability * 1000) / 1000,
      achievability: r.achievability,
      concepts: nodes(p).slice(0, 2).map((n) => n.phrase),
      structure: "comparison section",
    }))
    .sort((a, b) => b.gap_priority - a.gap_priority);
  return { slug: "topics", engines, rows: rows.map(({ achievability: _a, ...rest }) => rest), gaps, withheld: lost.length - gaps.length };
}

/** The A5 leader per topic, shared with the Prompts topic chips so both views agree. */
export function topicLeaders(p: DemoProject, plan: Tier): Map<string, { label: string; is_brand: boolean }> {
  return new Map(topicsDetail(p, plan).rows.map((r) => [r.topic_id, r.leader]));
}

// ── A6 ──────────────────────────────────────────────────────────────────────────────────────────
function sentimentDetail(p: DemoProject): Extract<GeoDetail, { slug: "sentiment" }> {
  const thread = { domain: "reddit.com", url: "https://reddit.com/r/sales/comments/1abcd" };
  const prompts = promptsOf(p).filter((x) => x.status === "active");
  const at = (i: number) => prompts[(i * 7) % prompts.length]?.text ?? "";
  const mentions: Extract<GeoDetail, { slug: "sentiment" }>["mentions"] = [
    { mention_id: "m1", engine: "chatgpt", prompt_text: at(1), label: "negative", span: `${p.name} can slow down noticeably once you pass a few hundred users.`, cues: ["slow down", "noticeably"], reason: "performance_caveat", citation: thread, factual_error: false },
    { mention_id: "m2", engine: "perplexity", prompt_text: at(2), label: "negative", span: `Several teams report ${p.name} reports lag on large datasets.`, cues: ["lag"], reason: "performance_caveat", citation: thread, factual_error: false },
    { mention_id: "m3", engine: "chatgpt", prompt_text: at(3), label: "neutral", span: `${p.name} works, though some users mention performance at scale.`, cues: ["though", "performance at scale"], reason: "performance_caveat", citation: thread, factual_error: false },
    { mention_id: "m4", engine: "google_aio", prompt_text: at(4), label: "negative", span: `Pricing for ${p.name} climbs quickly as you add seats.`, cues: ["climbs quickly"], reason: "pricing_concern", citation: { domain: "g2.com", url: "https://g2.com/products/reviews" }, factual_error: false },
    { mention_id: "m5", engine: "gemini", prompt_text: at(5), label: "negative", span: `${p.name} has no free plan.`, cues: ["no free plan"], reason: "factual_error", citation: null, factual_error: true },
  ];
  return { slug: "sentiment", negative_cell_rate: 0.034, mentions, clusters: [{ ...thread, count: 3, of_total: 5, engines: ["chatgpt", "perplexity"] }] };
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
      const missing = d.nodes.filter((n) => n.status === "absent");
      return {
        summary: { ...base, status: "ready", headline: missing.length ? `${missing.map((n) => n.label).join(" and ")} missing · sameAs ${d.same_as.present} of ${d.same_as.total}` : `Present on every authoritative node · sameAs ${d.same_as.present} of ${d.same_as.total}`, score: d.disambiguation.risk === "high" ? null : d.score, verdict: missing.length || d.same_as.finding_href ? "action" : "no_action", lever_rank: lever(p.slug === "stripe-payments" ? null : 4) },
        detail: d,
        actions: [
          ...(d.same_as.finding_href ? [action(p, "Fix sameAs", null, d.same_as.finding_href)] : []),
          ...missing.map((n) => (n.key === "g2_or_capterra" ? action(p, "G2 profile playbook", null, "sources?playbook=g2.com") : action(p, `Create ${n.label} entry`, `Create a ${n.label} entry for ${p.name}`))),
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
      const high = d.project_divergence >= 0.45 && d.qualifying_prompts >= 10;
      const loser = top?.loser ?? "chatgpt";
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
      const owned = d.rows.filter((r) => r.leader.is_brand).sort((a, b) => b.intent_weight - a.intent_weight)[0];
      const lostTo = d.rows.find((r) => !r.leader.is_brand);
      return {
        summary: { ...base, status: "ready", headline: [owned ? `You own ${owned.label}` : null, lostTo ? `${lostTo.leader.label} owns ${lostTo.label}` : null].filter(Boolean).join(" · ") || null, score: null, verdict: d.gaps.length ? "action" : "no_action", lever_rank: lever(d.gaps.length ? 5 : null) },
        detail: d,
        actions: d.gaps.map((g) => action(p, `Plan ${g.label} content`, `Plan content for “${g.label}” against ${comp}`)),
      };
    }
    case "sentiment": {
      if (thin) return none("insufficient");
      const d = sentimentDetail(p);
      const c = d.clusters[0]!;
      return {
        summary: { ...base, status: "ready", headline: `${c.count} of ${c.of_total} non-positive mentions trace to one ${c.domain} thread`, score: null, verdict: "action", lever_rank: lever(6) },
        detail: d,
        actions: [
          action(p, "Respond in the thread", null, "sources?playbook=reddit.com", c.engines),
          action(p, "Correct the factual error", `Correct the “no free plan” claim engines repeat about ${p.name}`),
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
