/**
 * DEMO ONLY. AUX Health (aux-and-geo-analysis §2–§5, scoring-models §7) and domain verification.
 * The score is computed with the published formula from the open findings, so it always agrees
 * with what the findings list shows — including the hard cap.
 */
import type { DomainVerification, VerificationMethod } from "@/lib/api/contract";
import type { AuxCategory, Patch, Severity } from "@/lib/api/pending";
import type { DemoAuxAudit as AuxAudit, DemoAuxFinding as AuxFinding } from "./models";
import { uuidFrom } from "./prompts";
import { DAY, hash } from "./random";
import type { DemoProject } from "./state";

export const CATEGORY_WEIGHT: Record<AuxCategory, number> = { crawler_access: 0.28, structured_data: 0.22, context_fitness: 0.2, render_mode: 0.15, entity_clarity: 0.09, freshness: 0.06 };
const SEVERITY_FACTOR: Record<Severity, number> = { critical: 1, high: 0.6, medium: 0.3, low: 0.1 };

/** The rules this demo uses, from the 34-rule catalog. W is the weight within its category. */
const RULES: Record<string, { title: string; category: AuxCategory; w: number; autofix: boolean }> = {
  "AUX-R-001": { title: "AI crawler Disallow", category: "crawler_access", w: 0.3, autofix: true },
  "AUX-R-004": { title: "llms.txt absent or invalid", category: "crawler_access", w: 0.06, autofix: true },
  "AUX-R-005": { title: "Bot-hostile edge rules (differential probe)", category: "crawler_access", w: 0.24, autofix: false },
  "AUX-R-012": { title: "Offer data absent", category: "structured_data", w: 0.09, autofix: true },
  "AUX-R-013": { title: "Schema ↔ visible-text contradiction", category: "structured_data", w: 0.11, autofix: false },
  "AUX-R-014": { title: "featureList absent or thin", category: "structured_data", w: 0.09, autofix: true },
  "AUX-R-017": { title: "FAQPage absent where warranted", category: "structured_data", w: 0.08, autofix: true },
  "AUX-R-020": { title: "Main-content ratio low", category: "context_fitness", w: 0.15, autofix: false },
  "AUX-R-021": { title: "Context block truncation risk", category: "context_fitness", w: 0.22, autofix: false },
  "AUX-R-026": { title: "JS-only main content", category: "render_mode", w: 0.34, autofix: false },
  "AUX-R-027": { title: "Structured data injected client-side only", category: "render_mode", w: 0.28, autofix: false },
  "AUX-R-028": { title: "Interaction-gated content", category: "render_mode", w: 0.22, autofix: false },
  "AUX-R-029": { title: "Slow first byte for bots", category: "render_mode", w: 0.16, autofix: false },
  "AUX-R-030": { title: "dateModified absent", category: "freshness", w: 0.5, autofix: true },
  "AUX-R-031": { title: "Content stale versus the category", category: "freshness", w: 0.5, autofix: false },
  "AUX-R-034": { title: "No canonical entity anchor", category: "entity_clarity", w: 0.36, autofix: true },
};

/** The category a demo rule belongs to (undefined for a code the demo does not use). */
export function ruleCategory(code: string): AuxCategory | undefined {
  return RULES[code]?.category;
}

/** Rules that need ownership context; named as excluded on an unverified domain (FR-AX-UI-05). */
const OWNER_ONLY = ["AUX-R-005", "AUX-R-028", "AUX-R-029", "AUX-R-031"];

type Seed = Omit<AuxFinding, "finding_id" | "title" | "category" | "auto_fixable" | "status" | "first_detected_at" | "last_seen_at" | "resolved_at" | "wont_fix" | "task_id" | "patch"> & { daysOld: number; resolvedDaysAgo?: number; patch?: (p: DemoProject) => Patch };

const jsonld = (p: DemoProject, key: string, target: string, body: object, review: string | null, explanation: string): Patch => ({
  patch_id: uuidFrom(p.id, "auxpatch", key),
  kind: "jsonld",
  target: `https://${p.rootDomain}${target}`,
  content: JSON.stringify({ "@context": "https://schema.org", ...body }, null, 2),
  content_before_hash: `sha256:${(hash(p.id + key) >>> 0).toString(16).padStart(8, "0")}`,
  page_matches: true,
  requires_human_review: review !== null,
  review_reason: review,
  explanation,
});

/** Copy-ready patches shared by findings and the tasks generated from them (aux-and-geo §5). */
export const PATCHES: Record<string, (p: DemoProject) => Patch> = {
  "AUX-R-001": (p) => ({
    patch_id: uuidFrom(p.id, "patch", "robots"),
    kind: "robots",
    target: `https://${p.rootDomain}/robots.txt`,
    content: "User-agent: GPTBot\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: Google-Extended\nAllow: /\n",
    content_before_hash: "sha256:7c9d2e41",
    page_matches: true,
    requires_human_review: false,
    review_reason: null,
    explanation: "Named AI agents are currently excluded. Explicit Allow blocks for named agents take precedence in every major crawler's matching algorithm.",
  }),
  "AUX-R-014": (p) => ({
    patch_id: uuidFrom(p.id, "patch", "featurelist"),
    kind: "jsonld",
    target: `https://${p.rootDomain}/products/crm`,
    content: JSON.stringify({ "@context": "https://schema.org", "@type": "SoftwareApplication", name: p.name, featureList: ["Pipeline analytics", "Workflow automation", "Custom reporting"] }, null, 2),
    content_before_hash: "sha256:4f2e9a10",
    page_matches: true,
    requires_human_review: true,
    review_reason: "featureList values are taken verbatim from the page's own capability headings. Confirm they are current before publishing.",
    explanation: "featureList covers fewer than half of the page's capability headings, so engines cannot list your features.",
  }),
};

const SEEDS: Record<string, { pages: number; findings: Seed[]; passed: string[] }> = {
  "hubspot-crm": {
    pages: 24,
    passed: ["robots.txt permits GPTBot, ClaudeBot, PerplexityBot, Google-Extended, Applebot", "llms.txt present and parseable", "No bot-hostile edge rules — AI user agents get the same 200 as a browser"],
    findings: [
      { rule_code: "AUX-R-021", severity: "critical", consequence: "Engines cut this section off before they reach your reporting facts", url: "/products/crm", selector: '§"Reporting"', affected_pages: 3, measured: "3,180 tokens in one block", threshold: "1,800 tokens without a subheading, list or table (critical above 3,000)", evidence: "The “Reporting” section runs 3,180 tokens with no subheading, list or table.", fix: "Split at the semantic boundaries suggested in the alignment analysis and add subheadings.", impact_score: 96, links: [{ label: "Split points in A1 alignment", href: "geo?analysis=alignment" }], daysOld: 30 },
      { rule_code: "AUX-R-026", severity: "high", consequence: "Crawlers that do not run JavaScript miss 41% of this page", url: "/pricing", selector: "main", affected_pages: 4, measured: "41% of main content appears only after JavaScript", threshold: "30% (critical above 60%)", evidence: "Raw HTML main text: 612 tokens. Rendered: 1,037 tokens.", fix: "Server-render the pricing tables, or pre-render this route.", impact_score: 88, links: [], daysOld: 30 },
      { rule_code: "AUX-R-014", severity: "high", consequence: "Engines cannot list your features from your own markup", url: "/products/crm", selector: 'script[type="application/ld+json"]', affected_pages: 1, measured: "featureList covers 3 of 9 capability headings", threshold: "at least 50% of the page's own H2/H3 capability headings", evidence: "SoftwareApplication.featureList: Pipeline analytics, Workflow automation, Custom reporting.", fix: "Add the remaining capability headings to featureList — values taken verbatim from the page.", impact_score: 74, links: [], daysOld: 21 },
      { rule_code: "AUX-R-012", severity: "high", consequence: "This is why AI shows no price for you", url: "/pricing", selector: 'script[type="application/ld+json"]', affected_pages: 6, measured: "Product.offers has no price or priceCurrency", threshold: "price and priceCurrency present when the page shows prices", evidence: "Visible text: “Starts at $20/month per seat”. Product.offers: absent.", fix: "Add offers with the price exactly as the page states it.", impact_score: 71, links: [{ label: "Rendering quality (D4): price not shown", href: "overview#rendering" }], rendering: "price", daysOld: 21, patch: (p) => jsonld(p, "offers", "/pricing", { "@type": "Product", name: p.name, offers: { "@type": "Offer", price: "20.00", priceCurrency: "USD" } }, "The price is taken from the page's visible text. Confirm it is current before publishing.", "Offer data lets engines show your price instead of a sentence.") },
      { rule_code: "AUX-R-017", severity: "medium", consequence: "Engines cannot lift your Q&A as answers", url: "/products/crm", selector: null, affected_pages: 6, measured: "7 question headings, no FAQPage markup", threshold: "3 or more question headings", evidence: "H2s such as “How long does setup take?” have no FAQPage markup.", fix: "Wrap the existing questions and answers in FAQPage JSON-LD.", impact_score: 48, links: [], daysOld: 14, patch: (p) => jsonld(p, "faq", "/products/crm", { "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "How long does setup take?", acceptedAnswer: { "@type": "Answer", text: "(the page's own answer)" } }] }, null, "Built from the page's own question headings and answers.") },
      { rule_code: "AUX-R-034", severity: "medium", consequence: "Engines may not connect your site to your profiles elsewhere", url: "/", selector: "Organization", affected_pages: 24, measured: "sameAs links 2 of 5 profiles you hold", threshold: "a sameAs link to each authoritative profile", evidence: "Organization.sameAs: linkedin.com/company/…, github.com/…", fix: "Add the missing profile URLs to Organization.sameAs.", impact_score: 44, links: [{ label: "A2 entity readiness", href: "geo?analysis=entity" }], daysOld: 40, patch: (p) => jsonld(p, "sameas", "/", { "@type": "Organization", name: p.name, sameAs: ["https://www.linkedin.com/company/…", "https://github.com/…", "https://en.wikipedia.org/wiki/…", "https://www.crunchbase.com/organization/…"] }, null, "Links only to profiles that exist; no new claims.") },
      { rule_code: "AUX-R-001", severity: "high", consequence: "Engines could not fetch the blog", url: "/robots.txt", selector: null, affected_pages: 6, measured: "GPTBot disallowed on /blog/", threshold: "named AI agents allowed on tracked paths", evidence: "User-agent: GPTBot · Disallow: /blog/", fix: "Allow named AI agents on /blog/.", impact_score: 80, links: [], daysOld: 60, resolvedDaysAgo: 9 },
    ],
  },
  "zendesk-service-hub": {
    pages: 12,
    passed: ["llms.txt present and parseable"],
    findings: [
      { rule_code: "AUX-R-001", severity: "critical", consequence: "Engines cannot fetch any page on this domain", url: "/robots.txt", selector: null, affected_pages: 12, measured: "Disallow: / for GPTBot and ClaudeBot", threshold: "named AI agents allowed on tracked paths", evidence: "User-agent: GPTBot · Disallow: /\nUser-agent: ClaudeBot · Disallow: /", fix: "Add explicit Allow blocks for named AI agents.", impact_score: 96, links: [], daysOld: 12 },
      { rule_code: "AUX-R-026", severity: "critical", consequence: "Crawlers that do not run JavaScript miss most of the page", url: "/pricing", selector: "main", affected_pages: 5, measured: "64% of main content appears only after JavaScript", threshold: "30% (critical above 60%)", evidence: "Raw HTML main text: 290 tokens. Rendered: 806 tokens.", fix: "Server-render the main content of these routes.", impact_score: 90, links: [], daysOld: 12 },
      { rule_code: "AUX-R-012", severity: "high", consequence: "This is why AI shows no price for you", url: "/pricing", selector: 'script[type="application/ld+json"]', affected_pages: 3, measured: "Product.offers has no price or priceCurrency", threshold: "price and priceCurrency present when the page shows prices", evidence: "Visible text: “From $19 per agent/month”. Product.offers: absent.", fix: "Add offers with the price exactly as the page states it.", impact_score: 70, links: [{ label: "Rendering quality (D4): price not shown", href: "overview#rendering" }], rendering: "price", daysOld: 12, patch: (p) => jsonld(p, "offers", "/pricing", { "@type": "Product", name: p.name, offers: { "@type": "Offer", price: "19.00", priceCurrency: "USD" } }, "The price is taken from the page's visible text. Confirm it is current before publishing.", "Offer data lets engines show your price instead of a sentence.") },
      { rule_code: "AUX-R-030", severity: "medium", consequence: "Engines cannot tell this content is current", url: "/", selector: null, affected_pages: 9, measured: "No dateModified on 9 of 12 pages", threshold: "dateModified in schema or a visible last-updated date", evidence: "No dateModified in schema; no visible date.", fix: "Add dateModified from your CMS's last-edited date.", impact_score: 40, links: [], daysOld: 12, patch: (p) => jsonld(p, "datemod", "/", { "@type": "WebPage", dateModified: "(your CMS last-edited date)" }, null, "Uses your CMS's own last-edited date.") },
    ],
  },
  "stripe-payments": {
    pages: 25,
    passed: ["robots.txt permits GPTBot, ClaudeBot, PerplexityBot, Google-Extended, Applebot", "llms.txt present and parseable", "Product.offers complete with price and currency"],
    findings: [
      { rule_code: "AUX-R-017", severity: "medium", consequence: "Engines cannot lift your Q&A as answers", url: "/payments", selector: null, affected_pages: 4, measured: "5 question headings, no FAQPage markup", threshold: "3 or more question headings", evidence: "H2s such as “Which payment methods are supported?” have no FAQPage markup.", fix: "Wrap the existing questions and answers in FAQPage JSON-LD.", impact_score: 46, links: [], daysOld: 18 },
      { rule_code: "AUX-R-026", severity: "high", consequence: "Crawlers that do not run JavaScript miss a third of these pages", url: "/payments/checkout", selector: "main", affected_pages: 8, measured: "34% of main content appears only after JavaScript", threshold: "30% (critical above 60%)", evidence: "Raw HTML main text: 702 tokens. Rendered: 1,064 tokens.", fix: "Server-render the checkout feature tables.", impact_score: 62, links: [], daysOld: 18 },
      { rule_code: "AUX-R-034", severity: "medium", consequence: "Engines may not connect your site to your profiles elsewhere", url: "/", selector: "Organization", affected_pages: 25, measured: "sameAs links 5 of 7 profiles you hold", threshold: "a sameAs link to each authoritative profile", evidence: "Organization.sameAs lacks the category directory and Crunchbase profiles.", fix: "Add the missing profile URLs to Organization.sameAs.", impact_score: 41, links: [{ label: "A2 entity readiness", href: "geo?analysis=entity" }], daysOld: 18 },
      { rule_code: "AUX-R-030", severity: "medium", consequence: "Engines cannot tell this content is current", url: "/docs", selector: null, affected_pages: 7, measured: "No dateModified on 7 of 25 pages", threshold: "dateModified in schema or a visible last-updated date", evidence: "No dateModified in schema; no visible date.", fix: "Add dateModified from your CMS's last-edited date.", impact_score: 38, links: [], daysOld: 18 },
    ],
  },
};

export type AuxState = DemoProject & {
  aux?: { findings: AuxFinding[]; audits: AuxAudit[] };
  verification?: { methods: Map<VerificationMethod, { nonce: string; verified_at: string | null; last_checked_at: string | null; checks: number }> };
};

export function isVerified(p: AuxState): boolean {
  if (p.slug !== "zendesk-service-hub" && p.profile) return true;
  return [...(p.verification?.methods.values() ?? [])].some((m) => m.verified_at);
}

function build(p: AuxState) {
  if (p.aux) return p.aux;
  const seed = SEEDS[p.slug] ?? { ...SEEDS["stripe-payments"]!, pages: 10 };
  const now = p.lastRunAt ?? Date.now();
  const findings: AuxFinding[] = (seed?.findings ?? []).map(({ daysOld, resolvedDaysAgo, patch, ...f }) => {
    const rule = RULES[f.rule_code]!;
    return {
      ...f,
      finding_id: uuidFrom(p.id, "finding", f.rule_code, f.url),
      title: rule.title,
      category: rule.category,
      auto_fixable: rule.autofix,
      url: `https://${p.rootDomain}${f.url}`,
      status: resolvedDaysAgo ? "resolved" : "open",
      first_detected_at: new Date(now - daysOld * DAY).toISOString(),
      last_seen_at: new Date(now - (resolvedDaysAgo ? resolvedDaysAgo + 30 : 1) * DAY).toISOString(),
      resolved_at: resolvedDaysAgo ? new Date(now - resolvedDaysAgo * DAY).toISOString() : null,
      wont_fix: null,
      task_id: null,
      patch: rule.autofix ? (patch?.(p) ?? PATCHES[f.rule_code]?.(p) ?? null) : null,
    };
  });
  p.aux = { findings, audits: [] };
  const prior = findings.filter((f) => f.resolved_at);
  const pages = seed?.pages ?? 0;
  p.aux.audits.push(audit(p, "scheduled", now - 40 * DAY, pages, findings.filter((f) => f.status !== "resolved").concat(prior), null));
  p.aux.audits.push(audit(p, "scheduled", now - 2 * DAY, pages, findings.filter((f) => f.status !== "resolved"), p.aux.audits[0]!));
  return p.aux;
}

/** scoring-models §7: subscores from open findings (wont_fix excluded), the hard cap applied. */
export function scoreOf(open: AuxFinding[], pages: number) {
  const categories = (Object.keys(CATEGORY_WEIGHT) as AuxCategory[]).map((category) => {
    const penalty = open
      .filter((f) => f.category === category)
      .reduce((a, f) => a + RULES[f.rule_code]!.w * SEVERITY_FACTOR[f.severity] * Math.max(0.25, pages ? f.affected_pages / pages : 1), 0);
    return { category, weight: CATEGORY_WEIGHT[category], subscore: Math.round(Math.min(1, Math.max(0, 1 - penalty)) * 1000) / 10 };
  });
  const uncapped = Math.round(categories.reduce((a, c) => a + c.weight * c.subscore, 0) * 10) / 10;
  const capped = open.some((f) => f.category === "crawler_access" && f.severity === "critical");
  return { categories, uncapped, capped, score: capped ? Math.min(uncapped, 72) : uncapped };
}

function audit(p: AuxState, trigger: AuxAudit["trigger"], at: number, pages: number, open: AuxFinding[], prev: AuxAudit | null): AuxAudit {
  const s = scoreOf(open, pages);
  const verified = isVerified(p);
  return {
    audit_id: uuidFrom(p.id, "audit", at),
    project_id: p.id,
    trigger,
    scope: verified ? "full" : "public_surface",
    status: "completed",
    completed_at: new Date(at).toISOString(),
    pages_crawled: pages,
    aux_score: s.score,
    uncapped_score: s.uncapped,
    capped: s.capped,
    delta: prev?.aux_score != null ? Math.round((s.score - prev.aux_score) * 10) / 10 : null,
    rule_version: "aux-rules@2026.08",
    categories: s.categories,
    excluded_rules: verified ? [] : OWNER_ONLY.map((rule_code) => ({ rule_code, title: RULES[rule_code]!.title })),
    passed: SEEDS[p.slug]?.passed ?? [],
    credits_charged: 0,
    manual_price: { credits: manualPrice(pages), pages },
    next_scheduled_at: new Date(at + 30 * DAY).toISOString(),
  };
}

/** Manual on-demand audit: a flat band up to 25 pages, then per page (plans-and-entitlements §4). */
export function manualPrice(pages: number): number {
  return 10 + Math.max(0, pages - 25);
}

export function findingsOf(p: AuxState): AuxFinding[] {
  return build(p).findings;
}

export function latestAudit(p: AuxState): AuxAudit | null {
  const a = build(p).audits;
  return a.at(-1) ?? null;
}

/** A finding is resolved only when a later audit fails to reproduce it — nothing else sets it. */
export function runAudit(p: AuxState, trigger: AuxAudit["trigger"], credits: number): AuxAudit {
  const state = build(p);
  const open = state.findings.filter((f) => f.status !== "resolved" && f.status !== "wont_fix");
  const now = Date.now();
  for (const f of open) f.last_seen_at = new Date(now).toISOString();
  const a = { ...audit(p, trigger, now, SEEDS[p.slug]?.pages ?? 10, open, latestAudit(p)), credits_charged: credits };
  state.audits.push(a);
  return a;
}

export function auxScoreOf(p: AuxState): number | null {
  return p.profile ? (latestAudit(p)?.aux_score ?? null) : null;
}

// ── domain verification (contract: /v1/projects/{id}/domain-verification) ──────────────────────
const METHODS: VerificationMethod[] = ["dns_txt", "well_known_file", "meta_tag"];

function instructions(method: VerificationMethod, domain: string, nonce: string): string {
  if (method === "dns_txt") return `Add a TXT record at _nominara-verify.${domain} with the value nominara-verify=${nonce}. DNS changes can take up to an hour to propagate.`;
  if (method === "well_known_file") return `Publish a file at https://${domain}/.well-known/nominara-${nonce}.txt containing exactly ${nonce}. It must return 200 directly — a redirect does not count as proof of control over ${domain}.`;
  return `Add <meta name="nominara-verify" content="${nonce}"> to the <head> of https://${domain}/.`;
}

function methodState(p: AuxState, method: VerificationMethod) {
  const m = p.verification?.methods.get(method);
  const verifiedSeed = isVerified(p) && !p.verification;
  const nonce = m?.nonce ?? (hash(`${p.id}|${method}`) >>> 0).toString(36).padStart(8, "0");
  return {
    domain: p.rootDomain,
    method,
    nonce,
    verified: verifiedSeed ? method === "dns_txt" : Boolean(m?.verified_at),
    verified_at: verifiedSeed && method === "dns_txt" ? new Date(p.createdAt + DAY).toISOString() : (m?.verified_at ?? null),
    last_checked_at: m?.last_checked_at ?? null,
    failure_reason: m && !m.verified_at && m.last_checked_at ? (method === "dns_txt" ? "record_absent" : method === "well_known_file" ? "file_absent" : "tag_absent") : null,
    instructions: instructions(method, p.rootDomain, nonce),
  } as DomainVerification["methods"][number];
}

export function verificationOf(p: AuxState): DomainVerification {
  const methods = METHODS.filter((m) => p.verification?.methods.has(m) || (isVerified(p) && !p.verification && m === "dns_txt")).map((m) => methodState(p, m));
  const verified = isVerified(p);
  return { domain: p.rootDomain, verified, audit_scope: verified ? "full" : "public_surface", methods };
}

export function startVerification(p: AuxState, method: VerificationMethod) {
  p.verification ??= { methods: new Map() };
  if (!p.verification.methods.has(method)) p.verification.methods.set(method, { nonce: (hash(`${p.id}|${method}|${Date.now()}`) >>> 0).toString(36).padStart(8, "0"), verified_at: null, last_checked_at: null, checks: 0 });
  return methodState(p, method);
}

/** DEMO: the first check fails (record not found yet), the second succeeds. */
export function checkVerification(p: AuxState, method: VerificationMethod) {
  const m = p.verification?.methods.get(method);
  if (!m) return null;
  m.checks += 1;
  m.last_checked_at = new Date().toISOString();
  if (m.checks >= 2) m.verified_at = m.last_checked_at;
  return methodState(p, method);
}
