/**
 * DEMO ONLY. Maps the demo backend's internal records to the SERVED wire shapes (the types derived
 * from @nominara/client in lib/api/contract.ts). The demo routes call these at the boundary, so a
 * screen sees the same fields whether the data comes from nominara-api or from here. Fields the API
 * does not serve are carried as the optional `*Extras` members (lib/api/pending.ts), and only the
 * demo ever fills them.
 */
import type { AuxAudit, AuxFinding, AuxPatch, Displacement } from "@/lib/api/contract";
import type { AuxAuditExtras, AuxFindingExtras, Patch } from "@/lib/api/pending";
import type { DemoAuxAudit, DemoAuxFinding, DemoDisplacement } from "./models";
import type { DemoProject } from "./state";
import { ruleCategory } from "./aux";
import { PASSAGE_SCOPED } from "./competitive";

const AUX_CATEGORIES = ["crawler_access", "structured_data", "context_fitness", "render_mode", "entity_clarity", "freshness"] as const;

type SourceClass = Displacement["citation_gap"][number]["source_class"];

function sourceClass(domain: string): SourceClass {
  if (/reddit|quora|stackexchange/.test(domain)) return "community_forum";
  if (/g2\.|capterra|trustpilot|gartner/.test(domain)) return "review_marketplace";
  if (/wikipedia|britannica/.test(domain)) return "encyclopedic";
  return "other";
}

const KIND: Record<DemoDisplacement["kind"], Displacement["kind"]> = {
  presence_lost: "presence_lost",
  position_lost: "position_lost",
  class_downgrade: "recommendation_lost",
  render_downgrade: "render_downgraded",
};

export function toWireDisplacement(d: DemoDisplacement, p: DemoProject, opts: { dismissedAt?: string | null; taskId?: string | null } = {}): Displacement {
  const tracked = new Set(p.competitors.map((c) => c.name));
  return {
    id: d.event_id,
    project_id: p.id,
    prompt_id: d.prompt_id,
    engine_key: d.engine_key,
    detected_at: d.detected_at,
    kind: KIND[d.kind],
    before_result_id: d.before_result_id,
    after_result_id: d.after_result_id,
    before_position: d.before.rank,
    after_position: d.after.rank,
    before_position_class: d.before.position_class,
    after_position_class: d.after.position_class,
    takers: d.takers.map((t) => ({
      entity_label: t.label,
      entity_id: null,
      is_tracked: tracked.has(t.label),
      position: t.rank,
      prominence: t.prominence,
      position_class: t.position_class as Displacement["takers"][number]["position_class"],
      citations: [],
    })),
    citation_gap: d.citation_gap.map((g) => {
      const domain = g.url.split("/")[0]!;
      return { url: `https://${g.url}`, domain, source_class: sourceClass(domain), held_by: g.held_by, brand_present: false, ...(g.scope ? { scope: g.scope } : {}) };
    }),
    concept_gap: d.concept_gap.map((c) => ({ concept: c.phrase, prevalence: c.corpus_doc_ratio, evidence_url: `https://${p.rootDomain}${c.absent_from}` })),
    passage_scoped_engines: [...PASSAGE_SCOPED],
    impact_score: d.impact_score,
    recovered_at: d.recovered_at,
    dismissed_at: opts.dismissedAt ?? null,
    task_id: opts.taskId ?? null,
    recovery_task_count: d.recovery_task_count,
    data_source: "demo",
  };
}

const SEVERITIES = ["critical", "high", "medium", "low"] as const;

export function toWireAudit(a: DemoAuxAudit, open: DemoAuxFinding[], nextScheduledAt: string | null = a.next_scheduled_at): AuxAudit & AuxAuditExtras {
  const unmeasured = AUX_CATEGORIES.filter((c) => !a.categories.some((x) => x.category === c));
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of open) if ((SEVERITIES as readonly string[]).includes(f.severity)) counts[f.severity]++;
  return {
    audit_id: a.audit_id,
    project_id: a.project_id,
    trigger: a.trigger,
    scope: a.scope === "full" ? "domain_root" : "public_surface",
    status: a.status,
    started_at: a.completed_at,
    completed_at: a.completed_at,
    created_at: a.completed_at ?? new Date(0).toISOString(),
    pages_crawled: a.pages_crawled,
    pages_failed: 0,
    aux_score: a.aux_score,
    // Decision 52: partial when a category is missing or a published one lists a rule that did not run.
    score_partial: unmeasured.length > 0 || a.excluded_rules.length > 0,
    unmeasured_categories: unmeasured,
    capped: a.capped,
    delta: a.delta,
    rule_version: a.rule_version,
    // A rule held back on an unverified domain is not evaluated, so its category's subscore is not a full measurement (decision 52).
    categories: a.categories.map((c) => ({ ...c, rules_not_evaluated: a.excluded_rules.filter((r) => ruleCategory(r.rule_code) === c.category).map((r) => r.rule_code) })),
    excluded_rules: a.excluded_rules,
    findings: counts,
    llms_txt_present: null,
    sitemap_url_count: null,
    // Not served by the API (lib/api/pending.ts AuxAuditExtras): the demo keeps the screens whole.
    manual_price: a.manual_price,
    credits_charged: a.credits_charged,
    passed: a.passed,
    uncapped_score: a.uncapped_score,
    next_scheduled_at: nextScheduledAt,
  };
}

const num = (s: string): number | null => {
  const n = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

const REVERSAL: Record<AuxPatch["kind"], NonNullable<AuxPatch["reversal"]>["operation"]> = { robots: "replace_file", jsonld: "remove_jsonld", markdown: "remove_block", html_fragment: "remove_fragment" };

/** The demo's patch as the API serves it (STORY-053): the Patch schema, free and 0 credits. */
export function toWirePatch(patch: Patch, f: DemoAuxFinding, p: DemoProject): AuxPatch {
  const kind: AuxPatch["kind"] = patch.kind === "llms_txt" ? "markdown" : patch.kind;
  return {
    patch_id: patch.patch_id,
    finding_id: f.finding_id,
    project_id: p.id,
    rule_code: f.rule_code,
    kind,
    target_url: patch.target,
    content_before_hash: patch.content_before_hash,
    content_after: patch.content,
    unified_diff: null,
    jsonld_blocks: kind === "jsonld" ? [JSON.parse(patch.content) as Record<string, unknown>] : null,
    reversal: { operation: REVERSAL[kind], content: null },
    preconditions: [{ kind: kind === "robots" ? "file_hash" : "page_hash", value: patch.content_before_hash }],
    explanation: patch.explanation,
    derivation: null,
    requires_human_review: patch.requires_human_review,
    review_reason: patch.review_reason,
    risk_flags: patch.requires_human_review ? ["verifiable_claim"] : [],
    page_matches: patch.page_matches,
    earlier_patch_ids: [],
    free: true,
    credits_charged: 0,
    created_at: f.first_detected_at,
  };
}

export function toWireFinding(f: DemoAuxFinding, p: DemoProject, auditId: string, ruleVersion: string): AuxFinding & AuxFindingExtras {
  const siteFile = f.rule_code === "AUX-R-001" ? "robots.txt" : f.rule_code === "AUX-R-004" ? "llms.txt" : null;
  return {
    finding_id: f.finding_id,
    audit_id: auditId,
    project_id: p.id,
    rule_code: f.rule_code,
    title: f.title,
    category: f.category,
    severity: f.severity,
    status: f.status,
    consequence: f.consequence,
    url: f.url,
    affected_pages: f.affected_pages,
    measured_value: num(f.measured),
    threshold_value: num(f.threshold),
    evidence: siteFile ? { file: siteFile, reason: f.title, snippet: f.evidence, line: null, subjects: [] } : { selector: f.selector, snippet: f.evidence, measured: f.measured, expected: f.threshold },
    auto_fixable: f.auto_fixable,
    requires_human_review: f.patch?.requires_human_review ?? false,
    wont_fix: f.wont_fix ? { reason: f.wont_fix.reason } : null,
    first_detected_at: f.first_detected_at,
    last_detected_at: f.last_seen_at,
    resolved_at: f.resolved_at,
    regressed_at: null,
    occurrence_count: 1,
    rule_version: ruleVersion,
    task_id: f.task_id,
    patch: f.patch ? toWirePatch(f.patch, f, p) : null,
    // Not served by the API (AuxFindingExtras).
    impact_score: f.impact_score,
    fix: f.fix,
    links: f.links,
    measured_text: f.measured,
    threshold_text: f.threshold,
    resurfaces_at: f.wont_fix?.resurfaces_at ?? null,
  };
}
