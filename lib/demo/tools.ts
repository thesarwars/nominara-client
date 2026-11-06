/**
 * DEMO ONLY. The six tools (product-spec F9, page-inventory §14). Deterministic per input, so the
 * same scan run twice differs only where the demo deliberately varies it (for Compare Runs).
 * Tool results never touch a project's scored data (FR-TL-11).
 */
import type { AuxAgentAccess, AuxSiteFilesAccess, AuxToolFinding, AuxToolResult, CompareResult, FinderEntity, ToolAuxFinding, ConvertPrefill, ScanAggregate, ScanEngineResult, SchemaFinding, ToolResult, ToolRun, ToolRunDetail } from "@/lib/api/pending";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { TOOLS_ENGINE_ORDER } from "@/lib/engines";
import { TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { findingsOf, isVerified, latestAudit, ruleCategory, scoreOf } from "./aux";
import { planValue, type Tier } from "./plans";
import { ARCHETYPES } from "./prompts";
import { clamp, DAY, hash, rng } from "./random";
import { state, type DemoProject, type DemoWorkspace } from "./state";

export function toolEngines(plan: Tier): string[] {
  return TOOLS_ENGINE_ORDER.slice(0, Number(planValue(plan, "tools.engine_set") ?? 2));
}

export const price = {
  scan: () => TOOL_SCHEDULE.find((t) => t.key === "visibility_scan")!.parts[0]!.credits,
  keep: (plan: Tier) => Number(planValue(plan, "prompts.credits_per_generated") ?? 1),
  answer: () => TOOL_SCHEDULE.find((t) => t.key === "prompt_research")!.parts[1]!.credits,
  finder: () => TOOL_SCHEDULE.find((t) => t.key === "competitor_finder")!.parts[0]!.credits,
  audit: (pages: number) => TOOL_SCHEDULE.find((t) => t.key === "aux_audit")!.parts[1]!.credits + Math.max(0, pages - 25),
};

/** The did-not-check line the AUX Audit tool presents (src/lib/tools/presentation.ts). */
export const AUX_DID_NOT_CHECK = "Site files and up to the requested pages only; nothing is scored into a project and no history is kept.";
/** The strings nominara-api stores with a scan (contracts/tools/visibility-scan.schema.ts, src/lib/tools/presentation.ts): the demo mirrors them so a stored run carries its own caveats. */
/** The scope statement nominara-api stores on a Competitor Finder result (contracts/tools/competitor-finder.schema.ts). */
export const FINDER_SCOPE_STATEMENT = "One engine, one query, one moment: these are the names this engine produced for this query, once. They are detections, not a list of your competitors.";
export const SCAN_SAMPLE_STATEMENT = "One sample per engine: each figure comes from a single answer at a single moment, so every figure is an estimate.";
/** The did-not-check line nominara-api stores for Prompt Research (src/lib/tools/presentation.ts). */
export const PR_DID_NOT_CHECK = "Only the prompts you selected, asked once; no tracked history, no competitor set, and no volume data.";
export const SCAN_DID_NOT_CHECK = "One query, one sample per engine, one moment: no other prompts, no repeat samples, and no trend.";

const FAILURE_REASON: Record<string, string> = { engine_timeout: "The engine did not answer in time." };
const humanReason = (code: string | null) => (code ? (FAILURE_REASON[code] ?? "The engine did not return an answer.") : "The engine did not return an answer.");

/** An answered engine row in the wire shape (`scan.engine_result`, and the same rows inside a stored snapshot). */
export function wireEngine(r: ScanEngineResult) {
  const at = r.captured_at ?? new Date().toISOString();
  return {
    engine: r.engine,
    cache_layer: r.cache_layer === "live" || r.cache_layer === null ? ("none" as const) : r.cache_layer,
    captured_at: at,
    latency_ms: r.latency_ms ?? 0,
    brand_present: r.brand_present ?? false,
    rank_position: r.rank_position,
    sov: r.sov ?? 0,
    sentiment: r.sentiment ?? { label: "absent" as const, score: null },
    citations: r.citations,
    excerpt: r.excerpt ?? "",
    age_ms: r.cache_layer === "live" || r.cache_layer === null ? 0 : Math.max(0, Date.now() - Date.parse(at)),
    estimated: true as const,
  };
}

export const wireFailures = (rows: ScanEngineResult[]) => rows.filter((x) => x.status === "failed").map((x) => ({ engine: x.engine, code: x.error ?? "engine_error", reason: humanReason(x.error) }));

/** The `scan.completed` event / the 201 body of a scan, in the wire shape. */
export function wireCompleted(id: string, rows: ScanEngineResult[], agg: ScanAggregate, duration: number, credits: number, prefill: ConvertPrefill | null) {
  const captured = agg.engines_succeeded.length > 0;
  return {
    tool_run_id: id,
    status: !captured ? ("failed" as const) : agg.engines_failed.length ? ("partial" as const) : ("completed" as const),
    duration_ms: duration,
    aggregate: {
      sov_estimate: agg.sov_estimate,
      citation_count: captured ? agg.citation_count : null,
      owned_citation_count: captured ? agg.owned_citation_count : null,
      sentiment_label: captured ? (agg.sentiment_label ?? "absent") : null,
      brand_present: captured ? agg.brand_present : null,
      engines_succeeded: agg.engines_succeeded,
      engines_failed: agg.engines_failed,
      estimated_fields: ["sov_estimate", "citation_count", "sentiment_label", "brand_present"],
    },
    engine_failures: wireFailures(rows),
    settled: true,
    credits: { charged: captured ? credits : 0, refunded: captured ? 0 : credits },
    deadline_reached: false,
    not_tracked: true as const,
    did_not_check: SCAN_DID_NOT_CHECK,
    sample_statement: SCAN_SAMPLE_STATEMENT,
    convert_cta: captured && prefill ? { endpoint: `/v1/tools/runs/${id}/convert`, prefill: { project_name: prefill.project_name || null, root_url: prefill.root_url, prompts: prefill.prompts, competitors: prefill.competitors } } : null,
  };
}

const POOLS: [RegExp, string[], string][] = [
  [/crm|sales|pipeline/i, ["Salesforce", "Pipedrive", "Zoho CRM", "HubSpot CRM"], "CRM"],
  [/billing|payment|subscription|checkout/i, ["Chargebee", "Recurly", "Paddle", "Stripe Billing"], "subscription billing"],
  [/help ?desk|support|ticket|service/i, ["Freshdesk", "Intercom", "Help Scout", "Zendesk"], "help desk software"],
];
const DOMAINS = ["g2.com", "reddit.com", "capterra.com", "techcrunch.com", "forbes.com"];

function poolFor(text: string): { names: string[]; category: string } {
  const hit = POOLS.find(([re]) => re.test(text));
  return hit ? { names: hit[1], category: hit[2] } : { names: ["Northwind", "Contoso", "Fabrikam", "Tailspin"], category: "software" };
}

const domainOf = (url: string | null, brand: string) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : `${brand.toLowerCase().replace(/[^a-z0-9]+/g, "")}.com`;
  } catch {
    return `${brand.toLowerCase().replace(/[^a-z0-9]+/g, "")}.com`;
  }
};

export function scanEngine(brand: string, url: string | null, query: string, engine: string, variant: number): ScanEngineResult {
  const r = rng(hash(`${brand}|${query}|${engine}|${variant}`));
  if (r() < 0.06) return { engine, status: "failed", error: "engine_timeout", cache_layer: null, captured_at: null, latency_ms: null, brand_present: null, rank_position: null, sov: null, sentiment: null, citations: [], excerpt: null };
  const cached = engine === "perplexity" && variant === 0;
  const present = r() < 0.82;
  const rank = present ? 1 + Math.floor(r() * 3) : null;
  const sov = present ? Math.round(clamp(0.48 - (rank! - 1) * 0.1 + (r() - 0.5) * 0.1, 0.05, 0.9) * 100) / 100 : 0;
  const owned = domainOf(url, brand);
  const others = [...DOMAINS].sort(() => r() - 0.5).slice(0, 2);
  const label = r() < 0.7 ? "positive" : "neutral";
  const comp = poolFor(query).names.filter((n) => n !== brand)[Math.floor(r() * 3)]!;
  return {
    engine,
    status: "ok",
    error: null,
    cache_layer: cached ? "l1" : "live",
    captured_at: new Date(Date.now() - (cached ? 8 * 3_600_000 : 0)).toISOString(),
    latency_ms: cached ? 41 : Math.round(1800 + r() * 7000),
    brand_present: present,
    rank_position: rank,
    sov,
    sentiment: present ? { label, score: label === "positive" ? 0.62 : 0.1 } : null,
    citations: (present ? [{ slot: 1, domain: owned, is_owned: true }] : []).concat(others.map((d, i) => ({ slot: i + (present ? 2 : 1), domain: d, is_owned: false }))),
    excerpt: present
      ? `For ${query.replace(/^best /i, "")}, **${brand}** ${rank === 1 ? "is the most common choice" : "is a strong option"} because of its integrations and reporting; **${comp}** is often compared.`
      : `Teams usually shortlist **${comp}** for ${query.replace(/^best /i, "")}.`,
  };
}

export function aggregate(rows: ScanEngineResult[]): ScanAggregate {
  const ok = rows.filter((x) => x.status === "ok");
  const cites = ok.flatMap((x) => x.citations);
  const pos = ok.filter((x) => x.sentiment?.label === "positive").length;
  const counts = new Map<string, number>();
  for (const c of cites) if (c.domain) counts.set(c.domain, (counts.get(c.domain) ?? 0) + 1);
  return {
    sov_estimate: ok.length ? Math.round((ok.reduce((a, x) => a + (x.sov ?? 0), 0) / ok.length) * 1000) / 1000 : null,
    citation_count: cites.length,
    owned_citation_count: cites.filter((c) => c.is_owned).length,
    sentiment_label: ok.some((x) => x.sentiment) ? (pos * 2 >= ok.length ? "positive" : "neutral") : null,
    brand_present: ok.some((x) => x.brand_present),
    best_rank: ok.reduce<number | null>((a, x) => (x.rank_position !== null && (a === null || x.rank_position < a) ? x.rank_position : a), null),
    top_domains: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([d]) => d),
    engines_succeeded: ok.map((x) => x.engine),
    engines_failed: rows.filter((x) => x.status === "failed").map((x) => x.engine),
  };
}

export function prefillFor(brand: string, url: string | null, prompts: string[], text: string): ConvertPrefill {
  return { project_name: brand, root_url: url, prompts, competitors: poolFor(text).names.filter((n) => n !== brand).slice(0, 2) };
}

// ── storage ─────────────────────────────────────────────────────────────────────────────────────
export function retentionDays(plan: Tier): number {
  return Number(planValue(plan, "retention.raw_captures_days") ?? 30);
}

export function store(ws: DemoWorkspace, row: Omit<ToolRun, "tool_run_id" | "created_at" | "pinned">, detail: Pick<ToolRunDetail, "engines" | "notes" | "result">, id = crypto.randomUUID()): ToolRunDetail {
  const now = new Date().toISOString();
  const run: ToolRun = { tool_run_id: id, created_at: now, pinned: false, ...row };
  const list = state().toolRuns.get(ws.id) ?? [];
  list.unshift(run);
  state().toolRuns.set(ws.id, list);
  const d: ToolRunDetail = { ...run, ...detail, expires_at: new Date(Date.now() + retentionDays(ws.plan) * DAY).toISOString(), converted_project_id: null };
  state().toolDetails.set(id, d);
  return d;
}

/** Seeded timeline rows get their snapshot the first time they are opened. */
export function detailOf(ws: DemoWorkspace, id: string): ToolRunDetail | null {
  const row = (state().toolRuns.get(ws.id) ?? []).find((r) => r.tool_run_id === id);
  if (!row) return null;
  const have = state().toolDetails.get(id);
  if (have) return { ...have, pinned: row.pinned };
  const engines = toolEngines(ws.plan);
  let result: ToolResult;
  if (row.tool_key === "visibility_scan") {
    const rows = engines.map((e) => scanEngine("Intercom", "https://intercom.com", "best help desk for startups", e, 0));
    result = { tool_key: "visibility_scan", brand: "Intercom", url: "https://intercom.com", query: "best help desk for startups", engines: rows, aggregate: aggregate(rows), duration_ms: 9012, prefill: prefillFor("Intercom", "https://intercom.com", ["best help desk for startups"], "help desk") };
  } else {
    result = { tool_key: "schema_builder", url: "https://hubspot.com/products/crm", findings: [] };
  }
  const d: ToolRunDetail = { ...row, engines, notes: notesFor(result), result, expires_at: new Date(Date.parse(row.created_at) + retentionDays(ws.plan) * DAY).toISOString(), converted_project_id: null };
  state().toolDetails.set(id, d);
  return d;
}

export function notesFor(r: ToolResult): string[] {
  const nt = METRIC_COPY.tools_not_tracked;
  switch (r.tool_key) {
    case "visibility_scan":
      return [nt, SCAN_DID_NOT_CHECK];
    case "prompt_research":
      return [nt, PR_DID_NOT_CHECK];
    case "competitor_finder":
      return [nt, "One engine, one category query, one moment: names the capture did not produce are not listed."];
    case "aux_audit":
      return [nt, AUX_DID_NOT_CHECK];
    case "schema_builder":
      return [nt, "Checked against the structured-data rules. Nothing was fetched."];
  }
}

// ── prompt research ─────────────────────────────────────────────────────────────────────────────
/** FR-TL-01: Discover generates 15; a run is capped at 10; a Keep saves up to 15; an entity named fewer than 3 times is "also mentioned". */
export const PR = { discover: 15, maxRun: 10, maxKeep: 15, threshold: 3 } as const;

export function discover(topic: string, brand: string | null): { text: string; archetype: string; priority: boolean }[] {
  const { names, category } = poolFor(topic);
  const cat = topic.trim() || category;
  return ARCHETYPES.slice(0, PR.discover).map((a, i) => {
    const tpl = a.t[i % a.t.length]!;
    return { text: tpl.replace("{cat}", cat).replace("{brand}", brand || names[0]!).replace("{comp}", names[1]!), archetype: a.a, priority: i < 3 };
  });
}

/**
 * A run's stored result in the shape nominara-api writes (contracts/tools/prompt-research.schema.ts). Brand-agnostic: nothing here names a
 * brand. Some answers fail, deterministically per prompt and engine, so the partial path is exercised; an engine that fails every answer is named.
 */
export function research(prompts: string[], engines: string[]) {
  const { names } = poolFor(prompts.join(" "));
  const tally = new Map<string, number>();
  const domains = new Map<string, { citations: number; answers: number }>();
  const perEngine = new Map(engines.map((e) => [e, { answered: 0, failed: 0 }]));
  const failures: { engine: string; prompt_index: number | null; code: string; reason: string }[] = [];
  prompts.forEach((p, i) =>
    engines.forEach((e) => {
      const counts = perEngine.get(e)!;
      if (rng(hash(`fail|${p}|${e}`))() < 0.1) {
        counts.failed++;
        failures.push({ engine: e, prompt_index: i, code: "engine_timeout", reason: "The engine did not answer in time." });
        return;
      }
      counts.answered++;
      const r = rng(hash(`${p}|${e}|${i}`));
      for (const n of names) if (r() < 0.7) tally.set(n, (tally.get(n) ?? 0) + 1);
      if (r() < 0.3) tally.set("Acme Suite", (tally.get("Acme Suite") ?? 0) + 1);
      for (const d of DOMAINS) if (r() < 0.45) {
        const cur = domains.get(d) ?? { citations: 0, answers: 0 };
        domains.set(d, { citations: cur.citations + 1 + Math.floor(r() * 2), answers: cur.answers + 1 });
      }
    }),
  );
  const total = [...tally.values()].reduce((a, b) => a + b, 0) || 1;
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1]);
  const asked = prompts.length * engines.length;
  const failed = failures.length;
  return {
    schema_version: 1 as const,
    mode: "run" as const,
    prompts,
    answers: { asked, answered: asked - failed, failed },
    entities: ranked.filter(([, n]) => n >= PR.threshold).map(([name, n]) => ({ name, answers_named: n, share_of_answer: Math.round((n / total) * 1000) / 1000 })),
    also_mentioned: ranked.filter(([, n]) => n < PR.threshold).map(([name, n]) => ({ name, answers_named: n })),
    also_mentioned_threshold: PR.threshold,
    domains: [...domains.entries()].sort((a, b) => b[1].citations - a[1].citations).map(([domain, d]) => ({ domain, citations: d.citations, answers_cited: d.answers })),
    engines: engines.map((engine) => ({ engine, ...perEngine.get(engine)! })),
    engine_failures: failures,
    estimated: true as const,
  };
}

/** A run still being answered: it settles on the first read after `readyAt` (demo has no worker). The charge was taken at accept; a run with no answer is refunded. */
const settling = new Map<string, { readyAt: number; charged: number; settle: () => void }>();
export const startSettling = (id: string, delayMs: number, charged: number, settle: () => void) => settling.set(id, { readyAt: Date.now() + delayMs, charged, settle });
export const isSettling = (id: string) => settling.has(id);
export function settleDue(id: string): void {
  const s = settling.get(id);
  if (s && Date.now() >= s.readyAt) {
    settling.delete(id);
    s.settle();
  }
}

// ── competitor finder ───────────────────────────────────────────────────────────────────────────
export function findCompetitors(url: string, engine: string) {
  const host = domainOf(url, "site");
  const { names, category } = poolFor(host + " " + (host.includes("hubspot") ? "crm" : host.includes("stripe") ? "billing" : host.includes("zendesk") ? "help desk" : ""));
  const query = `best ${category} for growing teams`;
  const r = rng(hash(`${url}|${engine}`));
  const entities = names
    .filter((n) => !host.startsWith(n.toLowerCase().split(" ")[0]!))
    .slice(0, 3)
    .map((name, i): FinderEntity => {
      const domain = DOMAINS[Math.floor(r() * DOMAINS.length)]!;
      // The last row has no cited website, so the demo exercises the labelled "no source cited" row too (decision 67b).
      const cited = i === 2 ? null : domain;
      const excerpt = `Teams comparing options usually look at ${name}${cited ? `, which ${cited} reviewers rate highly for ease of setup` : ""}.`;
      const at = excerpt.indexOf(name);
      return { name, span: { char_start: at, char_end: at + name.length }, excerpt, cited_domain: cited, source_status: cited === null ? "no_source_cited" : "cited" };
    });
  return { category, query, entities };
}

// ── AUX audit tool ──────────────────────────────────────────────────────────────────────────────
const AGENTS = ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "Applebot-Extended"];

function projectFor(wsId: string, domain: string): DemoProject | null {
  return [...state().projects.values()].find((p) => p.workspaceId === wsId && p.rootDomain === domain && p.profile) ?? null;
}

export function siteFiles(domain: string, project: DemoProject | null) {
  const blocked = project?.slug === "zendesk-service-hub";
  return [
    { file: "/robots.txt", status: 200, verdicts: AGENTS.map((agent) => ({ agent, verdict: (blocked && (agent === "GPTBot" || agent === "ClaudeBot") ? "blocked" : agent === "Applebot-Extended" ? "not_mentioned" : "allowed") as "allowed" | "blocked" | "not_mentioned", line: blocked && (agent === "GPTBot" || agent === "ClaudeBot") ? `User-agent: ${agent} · Disallow: /` : agent === "Applebot-Extended" ? null : "User-agent: * · Allow: /" })), note: null },
    { file: "/llms.txt", status: domain.includes("stripe") || domain.includes("hubspot") || domain.includes("zendesk") ? 200 : 404, verdicts: [], note: domain.includes("stripe") || domain.includes("hubspot") || domain.includes("zendesk") ? "Present and parseable." : "Absent — engines fall back to your sitemap and links." },
    { file: "/sitemap.xml", status: 200, verdicts: [], note: "Found via robots.txt · 412 URLs · lastmod current on 91%." },
  ];
}

export function auditTool(ws: DemoWorkspace, mode: "site_files" | "full", url: string) {
  const domain = domainOf(url, "site");
  const project = projectFor(ws.id, domain);
  const verified = project ? isVerified(project) : false;
  if (mode === "site_files") return { domain, verified, project, findings: [] as ToolAuxFinding[], score: null, excluded: [] as { rule_code: string; title: string }[], pages: 0 };
  if (project) {
    const a = latestAudit(project)!;
    const open = findingsOf(project).filter((f) => f.status !== "resolved" && f.status !== "wont_fix");
    const s = scoreOf(open, a.pages_crawled);
    return { domain, verified, project, findings: verified ? open : open.filter((f) => new URL(f.url).pathname === new URL(url).pathname || f.url.endsWith("robots.txt")), score: { aux_score: s.score, capped: s.capped, categories: s.categories.map(({ category, subscore }) => ({ category, subscore })) }, excluded: a.excluded_rules, pages: verified ? a.pages_crawled : 1 };
  }
  const excluded = [
    { rule_code: "AUX-R-005", title: "Bot-hostile edge rules (differential probe)" },
    { rule_code: "AUX-R-028", title: "Interaction-gated content" },
    { rule_code: "AUX-R-029", title: "Slow first byte for bots" },
    { rule_code: "AUX-R-031", title: "Content stale versus the category" },
  ];
  return { domain, verified: false, project: null, findings: [] as ToolAuxFinding[], score: { aux_score: 88.4, capped: false, categories: [] }, excluded, pages: 1 };
}

/** The site-files half of an AUX Audit tool result: what each AI agent may do, in words (contracts/tools/aux-audit.schema.ts). */
export function auxSiteFilesAccess(domain: string, project: DemoProject | null): AuxSiteFilesAccess {
  const files = siteFiles(domain, project);
  const robots = files[0]!;
  const agents: AuxAgentAccess[] = robots.verdicts.map((v) => ({
    agent: v.agent,
    access: v.verdict === "blocked" ? "blocked" : "allowed",
    meaning: v.verdict === "blocked" ? `${v.agent} cannot read any page, so the engine behind it cannot cite you.` : v.verdict === "not_mentioned" ? `${v.agent} is not named in robots.txt, so it follows the general rules and may read your pages.` : `${v.agent} may read your pages.`,
  }));
  const blocked = agents.filter((a) => a.access === "blocked").map((a) => a.agent);
  const llms = files[1]!;
  return {
    summary: blocked.length > 0 ? `${blocked.join(" and ")} ${blocked.length === 1 ? "is" : "are"} blocked from your whole site; the other AI agents may read it.` : "No AI agent is blocked: every crawler we checked may read your site.",
    agents,
    files: [
      { file: "robots.txt", state: "present", meaning: "Tells AI crawlers which paths they may read." },
      { file: "llms.txt", state: llms.status === 200 ? "present" : "absent", meaning: llms.status === 200 ? "Gives engines a curated entry point to your site." : "No llms.txt: engines fall back to your sitemap and links." },
      { file: "sitemap", state: "present", meaning: "Lets engines find pages without following every link." },
    ],
    checked_at: new Date().toISOString(),
  };
}

const toToolFinding = (f: ToolAuxFinding): AuxToolFinding => ({
  consequence: f.consequence,
  title: f.title,
  rule_code: f.rule_code,
  category: f.category,
  severity: f.severity,
  url: f.url,
  affected_pages: f.affected_pages,
  measured_value: null,
  threshold_value: null,
  evidence: { snippet: f.evidence },
  auto_fixable: f.auto_fixable,
  requires_human_review: f.patch?.requires_human_review ?? false,
  patch: f.patch
    ? { kind: f.patch.kind === "llms_txt" ? "markdown" : f.patch.kind, target_url: f.patch.target, content_after: f.patch.content, unified_diff: null, explanation: f.patch.explanation, derivation: null, requires_human_review: f.patch.requires_human_review, review_reason: f.patch.review_reason, risk_flags: [], preconditions: [], free: true, credits_charged: 0 }
    : null,
});

/** The stored result of an AUX Audit tool run: the wire shape nominara-api stores, built from the demo's audit state. */
export function auxToolResult(ws: DemoWorkspace, mode: "site_files" | "full", url: string, pages: number): AuxToolResult {
  const a = auditTool(ws, mode, url);
  const base = { schema_version: 1 as const, mode, url, host: a.domain, domain_verified: a.verified, scope: a.verified ? ("key_pages" as const) : ("public_surface" as const), site_files: auxSiteFilesAccess(a.domain, a.project) };
  if (mode === "site_files") return { ...base, scope: "public_surface", audit: null };
  const excluded = a.excluded.map((x) => ({ rule_code: x.rule_code, title: x.title, category: ruleCategory(x.rule_code) ?? ("context_fitness" as const), weight_points: 2.5, reason: "Needs ownership of the domain to run." }));
  const weight = excluded.reduce((n, x) => n + x.weight_points, 0);
  return {
    ...base,
    audit: {
      score: { value: a.score ? a.score.aux_score : null, partial: excluded.length > 0, label: excluded.length > 0 ? "Partial score — public surface only" : "AUX score", excluded_weight_points: weight, unmeasured_categories: [], capped: a.score?.capped ?? false },
      excluded_rules: excluded,
      scope_note: a.verified ? null : "This domain is not verified, so only the URL you gave and the site files were audited.",
      findings: a.findings.map(toToolFinding),
      findings_total: a.findings.length,
      findings_omitted: 0,
      patches_included: a.findings.filter((f) => f.patch).length,
      pages: { requested: pages, raw_fetched: pages, rendered_fetched: pages, judged: pages, unreachable: [] },
      charge: { credits: price.audit(pages), band_label: pages <= 25 ? "up to 25 pages" : `${pages} pages (25 included, +1 credit per extra page)`, site_files_included: true, patches_credits: 0 },
    },
  };
}

// ── schema check on a stored fetch ──────────────────────────────────────────────────────────────
export function schemaCheck(wsId: string, url: string): SchemaFinding[] | null {
  const domain = domainOf(url, "site");
  const project = projectFor(wsId, domain);
  if (!project) return null;
  const path = new URL(url).pathname;
  const out: SchemaFinding[] = findingsOf(project)
    .filter((f) => f.category === "structured_data" && f.status !== "resolved" && new URL(f.url).pathname === path)
    .map((f) => ({ rule_code: f.rule_code, severity: f.severity, consequence: f.consequence, detail: f.measured }));
  if (path === "/pricing") out.push({ rule_code: "AUX-R-013", severity: "critical", consequence: "Engines may quote a price your page does not show", detail: "Product.name in schema reads “Starter”; the visible plan name is “Starter Suite”." });
  return out;
}

// ── compare runs ────────────────────────────────────────────────────────────────────────────────
type DiffOp = { op: "same" | "add" | "del"; text: string };

function wordDiff(a: string, b: string): DiffOp[] {
  const x = a.split(/\s+/);
  const y = b.split(/\s+/);
  const m = x.length;
  const n = y.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i]![j] = x[i] === y[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (x[i] === y[j]) {
      out.push({ op: "same", text: x[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ op: "del", text: x[i++]! });
    else out.push({ op: "add", text: y[j++]! });
  }
  while (i < m) out.push({ op: "del", text: x[i++]! });
  while (j < n) out.push({ op: "add", text: y[j++]! });
  return out;
}

export function compare(a: ToolRunDetail, b: ToolRunDetail): CompareResult {
  const [older, newer] = Date.parse(a.created_at) <= Date.parse(b.created_at) ? [a, b] : [b, a];
  const meta = (d: ToolRunDetail) => ({ tool_run_id: d.tool_run_id, created_at: d.created_at, expires_at: d.expires_at });
  if (older.result.tool_key === "visibility_scan" && newer.result.tool_key === "visibility_scan") {
    const o = older.result;
    const nw = newer.result;
    const engines = [...new Set([...o.engines.map((e) => e.engine), ...nw.engines.map((e) => e.engine)])];
    return {
      tool_key: "visibility_scan",
      older: meta(older),
      newer: meta(newer),
      scan: engines.map((engine) => {
        const x = o.engines.find((e) => e.engine === engine);
        const y = nw.engines.find((e) => e.engine === engine);
        const cx = new Set(x?.citations.flatMap((c) => (c.domain ? [c.domain] : [])) ?? []);
        const cy = new Set(y?.citations.flatMap((c) => (c.domain ? [c.domain] : [])) ?? []);
        return {
          engine,
          presence: [x?.brand_present ?? null, y?.brand_present ?? null],
          rank: [x?.rank_position ?? null, y?.rank_position ?? null],
          sov: [x?.sov ?? null, y?.sov ?? null],
          sentiment: [x?.sentiment?.label ?? null, y?.sentiment?.label ?? null],
          citations_gained: [...cy].filter((d) => !cx.has(d)),
          citations_lost: [...cx].filter((d) => !cy.has(d)),
          excerpt_diff: wordDiff(x?.excerpt ?? "", y?.excerpt ?? ""),
        };
      }),
      audit: null,
    };
  }
  if (older.result.tool_key === "aux_audit" && newer.result.tool_key === "aux_audit") {
    const rules = (x: typeof older.result) => new Set((x.audit?.findings ?? []).map((f) => f.rule_code));
    const ox = rules(older.result);
    const nx = rules(newer.result);
    return { tool_key: "aux_audit", older: meta(older), newer: meta(newer), scan: null, audit: { score: [older.result.audit?.score.value ?? null, newer.result.audit?.score.value ?? null], resolved: [...ox].filter((r) => !nx.has(r)), regressed: [], new: [...nx].filter((r) => !ox.has(r)) } };
  }
  return { tool_key: older.tool_key, older: meta(older), newer: meta(newer), scan: null, audit: null };
}

// ── the published contract (STORY-078) ──────────────────────────────────────────────────────────
// GET|PATCH /v1/tools/runs[/{id}] and POST …/convert are served by the typed client, so the demo answers them in the
// documented shape. The stored rows keep the richer view shape the other (still pending) tool routes return directly.

export function contractRun(ws: DemoWorkspace, id: string) {
  settleDue(id);
  const d = detailOf(ws, id);
  if (!d) return null;
  const r = d.result;
  const scan = r.tool_key === "visibility_scan" ? r : null;
  const audit = r.tool_key === "aux_audit" ? r : null;
  const research = r.tool_key === "prompt_research" ? r : null;
  const researchRun = research?.mode === "run" ? research : null;
  const finder = r.tool_key === "competitor_finder" ? r : null;
  const schema = r.tool_key === "schema_builder" ? r : null;
  const url = scan?.url ?? finder?.prefill.root_url ?? audit?.url ?? schema?.url ?? null;
  const failed = d.status === "failed";
  return {
    id: d.tool_run_id,
    tool_key: d.tool_key,
    status: d.status,
    created_by: null,
    created_at: d.created_at,
    expires_at: d.expires_at,
    pinned: d.pinned,
    inputs: {
      // The contract has no title; the app derives one from the inputs. A row whose subject is not a brand (a schema check,
      // an audit) carries the stored title's subject here so the derived title reads exactly as the row was named.
      brand_name: scan?.brand ?? (research ? (d.brand ?? null) : (d.title.split(" — ").slice(1).join(" — ") || null)),
      brand_url: scan?.url ?? null,
      target_url: scan ? null : url,
      query_text: scan?.query ?? finder?.scope.query ?? null,
      prompt_texts: research ? research.prompts : null,
      engine_keys: d.engines,
      locale: "en-US",
    },
    headline: {
      sov_estimate: scan?.aggregate.sov_estimate ?? null,
      citation_count: scan?.aggregate.citation_count ?? null,
      sentiment_label: scan ? (scan.aggregate.sentiment_label ?? "absent") : null,
      brand_present: scan?.aggregate.brand_present ?? null,
      aux_score: audit?.audit?.score.value ?? null,
      entities_found: finder?.entities.length ?? researchRun?.entities.length ?? null,
      pages_scanned: audit?.audit?.pages.judged ?? null,
      items_kept: research?.mode === "keep" ? research.kept_count : null,
    },
    engines_succeeded: scan ? scan.aggregate.engines_succeeded : finder ? (failed ? [] : d.engines) : researchRun ? researchRun.engines.filter((e) => e.answered > 0).map((e) => e.engine) : d.engines,
    engines_failed: scan ? scan.aggregate.engines_failed : finder ? (failed ? d.engines : []) : (researchRun?.engines.filter((e) => e.answered === 0).map((e) => e.engine) ?? []),
    credits_charged: d.credits_charged,
    duration_ms: scan?.duration_ms ?? null,
    cache_layer: "live" as const,
    error_code: failed ? (finder ? "no_entities_named" : "engine_unavailable") : null,
    diff_base_run_id: null,
    diff_compare_run_id: null,
    converted_project_id: d.converted_project_id,
    converted_at: d.converted_project_id ? d.created_at : null,
    presentation: {
      not_tracked: true as const,
      not_tracked_note: d.notes[0] ?? METRIC_COPY.tools_not_tracked,
      did_not_check: d.notes.slice(1).join(" "),
      estimated_fields: scan ? (["sov_estimate"] as const) : researchRun ? (["sov_estimate", "entities_found"] as const) : [],
    },
    expired: null,
    _detail: d,
  };
}

/** The list item and the detail share one body; the detail adds `result` and `conversion`. */
export function contractItem(ws: DemoWorkspace, id: string) {
  const full = contractRun(ws, id);
  if (!full) return null;
  const { _detail, ...item } = full;
  void _detail;
  return item;
}

export function contractDetail(ws: DemoWorkspace, id: string) {
  const full = contractRun(ws, id);
  if (!full) return null;
  const { _detail: d, ...item } = full;
  const prefill = "prefill" in d.result ? d.result.prefill : { project_name: "", root_url: null, prompts: [], competitors: [] };
  const { prefill: _p, ...rest } = d.result as ToolResult & { prefill?: ConvertPrefill };
  void _p;
  // A stored scan is the STORY-079 snapshot, not the richer view the other tools still return.
  const result =
    d.result.tool_key === "visibility_scan"
      ? { schema_version: 1 as const, sample_statement: SCAN_SAMPLE_STATEMENT, one_sample_per_engine: true as const, engines: d.result.engines.filter((x) => x.status === "ok").map(wireEngine), engine_failures: wireFailures(d.result.engines), competitors: prefill.competitors, deadline_reached: false }
      : rest;
  return {
    ...item,
    result: isSettling(id) ? null : result,
    conversion: {
      state: d.converted_project_id ? ("converted" as const) : d.status === "failed" ? ("unavailable" as const) : ("available" as const),
      reason: d.status === "failed" && !d.converted_project_id ? ("run_failed" as const) : null,
      credits: 0 as const,
      prefill: { project_name: prefill.project_name || null, root_url: prefill.root_url, prompts: prefill.prompts, competitors: prefill.competitors },
    },
  };
}
