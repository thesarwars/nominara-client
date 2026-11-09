/** DEMO ONLY. AUX audits, findings and domain verification (api-specification §3 AUX, Projects). */
import type { Task } from "@/lib/api/pending";
import type { DemoAuxFinding as AuxFinding } from "../models";
import type { VerificationMethod } from "@/lib/api/contract";
import { checkVerification, findingsOf, latestAudit, manualPrice, runAudit, startVerification, verificationOf, type AuxState } from "../aux";
import { available, debit, json, problem, projectOf, walletHeaders, workspaceOf, type Ctx, type Route } from "../http";
import { uuidFrom } from "../prompts";
import { DAY } from "../random";
import { state } from "../state";
import { toWireAudit, toWireFinding } from "../wire";
import { tasksOf } from "../tasks";
import { toServed } from "./plan";

const METHODS: VerificationMethod[] = ["dns_txt", "well_known_file", "meta_tag"];

const OPEN_STATUS = ["open", "acknowledged", "in_progress", "regressed"];

/** The served audit row: the open findings feed its severity counts. */
function wireAudit(p: AuxState, a: NonNullable<ReturnType<typeof latestAudit>>) {
  return toWireAudit(a, findingsOf(p).filter((f) => OPEN_STATUS.includes(f.status)));
}

/** Links each finding to the task generated from it (same rule code), so the UI can open it. */
function withTasks(p: AuxState, list: AuxFinding[]): AuxFinding[] {
  const tasks = tasksOf(p);
  return list.map((f) => ({ ...f, task_id: f.task_id ?? tasks.find((t) => t.rule_code === f.rule_code && t.status !== "dismissed")?.task_id ?? null }));
}

function findFinding(ctx: Ctx, id: string) {
  for (const p of state().projects.values()) {
    if (p.workspaceId !== ctx.workspaceId) continue;
    const f = findingsOf(p).find((x) => x.finding_id === id);
    if (f) return { p, f };
  }
  return null;
}

/** The price breakdown the API serves: a flat band up to 25 pages, then per page (see manualPrice). */
function pricing(credits: number, pages: number) {
  return { pages_priced: pages, base_credits: 10, base_page_band: 25, extra_page_credits: credits - 10 };
}

export const auxRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/aux-audits$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const a = p.profile ? latestAudit(p) : null;
      const limit = Number(ctx.url.searchParams.get("limit") ?? 50);
      return json(a ? [wireAudit(p, a)] : [], 200, {}, { cursor_next: null, has_more: false, limit });
    },
  ],
  [
    "GET",
    /^\/v1\/aux-audits\/([^/]+)$/,
    (ctx, m) => {
      for (const p of state().projects.values()) {
        if (p.workspaceId !== ctx.workspaceId || !p.profile) continue;
        const a = (p as AuxState).aux?.audits.find((x) => x.audit_id === m[1]);
        if (a) return json(wireAudit(p as AuxState, a));
      }
      return problem(404, "not_found", "Audit not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/aux-audits$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      if (!p || !p.profile) return problem(404, "not_found", "Project not found.");
      const price = manualPrice(latestAudit(p)?.pages_crawled ?? 10);
      const shown = Number(ctx.req.headers.get("x-nominara-confirmed-credits"));
      if (shown !== price) return problem(409, "price_changed", "The price changed. Review the new figure.", { shown, recomputed: price, reason: "page_count_changed" });
      const w = state().wallets.get(ws.id)!;
      if (available(w) < price) return problem(402, "insufficient_credits", `This audit needs ${price} credits.`, { required: price, available: available(w), packs: [] }, { kind: "purchase_credits", url: "/settings/billing" });
      debit(ws.id, price, "aux_audit_manual", p.id, "aux_audit");
      const done = runAudit(p, "manual", price);
      // The API answers 202 with the audit queued; the demo runs it inline, so it is already completed.
      return json({ audit_id: done.audit_id, status: "completed", trigger: "manual", requested_scope: "key_pages", credits_charged: price, credits_refunded: 0, pricing: pricing(price, done.pages_crawled) }, 202, walletHeaders(ws.id));
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/aux-audits\/preview$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p || !p.profile) return problem(404, "not_found", "Project not found.");
      const pages = latestAudit(p)?.pages_crawled ?? 10;
      return json({ credits: manualPrice(pages), requested_scope: "key_pages", pricing: pricing(manualPrice(pages), pages), credits_charged: 0 });
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/aux-findings$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const page = { cursor_next: null, has_more: false, limit: Number(ctx.url.searchParams.get("limit") ?? 50) };
      if (!p.profile) return json([], 200, {}, page);
      const status = ctx.url.searchParams.get("status");
      const severity = ctx.url.searchParams.get("severity");
      const list = findingsOf(p).filter((f) => (!status || status.split(",").includes(f.status)) && (!severity || f.severity === severity));
      const audit = latestAudit(p);
      return json(
        withTasks(p, list)
          .sort((a, b) => b.impact_score - a.impact_score)
          .map((f) => toWireFinding(f, p, audit?.audit_id ?? "", audit?.rule_version ?? "")),
        200,
        {},
        page,
      );
    },
  ],
  [
    "PATCH",
    /^\/v1\/aux-findings\/([^/]+)$/,
    (ctx, m) => {
      const hit = findFinding(ctx, m[1]!);
      if (!hit) return problem(404, "not_found", "Finding not found.");
      const b = ctx.body as { status?: string; reason?: string };
      if (b.status === "resolved") return problem(422, "validation_failed", "A finding is resolved only when a later audit fails to reproduce it.");
      if (b.status === "acknowledged") hit.f.status = "acknowledged";
      else if (b.status === "wont_fix") {
        if (!b.reason?.trim()) return problem(400, "validation_failed", "Won't fix needs a reason.");
        hit.f.status = "wont_fix";
        hit.f.wont_fix = { reason: b.reason.trim(), resurfaces_at: new Date(Date.now() + 180 * DAY).toISOString() };
      } else if (b.status === "open" && hit.f.status === "acknowledged") hit.f.status = "open";
      else return problem(400, "validation_failed", "Allowed: acknowledged, or wont_fix with a reason.");
      return json(toWireFinding(withTasks(hit.p, [hit.f])[0]!, hit.p, latestAudit(hit.p)?.audit_id ?? "", latestAudit(hit.p)?.rule_version ?? ""));
    },
  ],
  [
    "POST",
    /^\/v1\/aux-findings\/([^/]+)\/create-task$/,
    (ctx, m) => {
      const hit = findFinding(ctx, m[1]!);
      if (!hit) return problem(404, "not_found", "Finding not found.");
      const existing = withTasks(hit.p, [hit.f])[0]!.task_id;
      if (existing) return problem(409, "conflict", "A task already exists for this finding.", { task_id: existing });
      const list = tasksOf(hit.p);
      const f = hit.f;
      const t: Task = {
        task_id: uuidFrom(hit.p.id, "task", f.finding_id),
        project_id: hit.p.id,
        short_ref: `${hit.p.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}-${200 + list.length}`,
        title: `${f.title} · ${new URL(f.url).pathname}`,
        status: "todo",
        severity: f.severity,
        kind: f.category === "entity_clarity" ? "authority" : f.category === "context_fitness" || f.category === "freshness" ? "content" : "technical",
        impact_score: f.impact_score,
        effort: f.auto_fixable ? "S" : "M",
        rule_code: f.rule_code,
        source: { type: "aux_finding", label: `AUX ${f.rule_code}`, href: `/p/${hit.p.slug}/aux?finding=${f.rule_code}` },
        affects_engines: [],
        assignee: null,
        goal_id: null,
        due_date: null,
        created_at: new Date().toISOString(),
        completed_at: null,
        review: null,
        measured: null,
        dismissed: null,
        patch: f.patch,
        playbook_domain: null,
        seeding: false,
      };
      list.unshift(t);
      f.task_id = t.task_id;
      return json(toServed(t, workspaceOf(ctx)), 201);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/domain-verification$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(verificationOf(p)) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/domain-verification$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const method = (ctx.body as { method?: VerificationMethod }).method;
      if (!method || !METHODS.includes(method)) return problem(400, "validation_failed", "method must be dns_txt, well_known_file or meta_tag.");
      return json(startVerification(p, method));
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/domain-verification\/check$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const method = (ctx.body as { method?: VerificationMethod }).method;
      const r = method ? checkVerification(p, method) : null;
      return r ? json(r) : problem(404, "not_found", "Start this verification method first.");
    },
  ],
];
