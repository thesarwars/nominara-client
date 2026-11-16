/** DEMO ONLY. Settings: workspace, team, keys, audit log, billing, integrations, domains (api-specification §3). */
import type { Addon, AddonChange, AddonKind, ApiKey, AuditEvent, AutoTopup, BillingUsage, DowngradeExcessItem, DowngradeKeep, Invoice, LedgerEntry, OwnershipTransfer, PlanChangePreview, MySession, RetentionExport, RevokeOtherSessionsResult, Subscription, WorkspaceDetail } from "@/lib/api/contract";
import type { CustomDomain } from "@/lib/api/pending";
import { connect, connectionView, correlationOf, disconnect, findConnection, gscOf, promptCandidatesOf, propertyMatches, queueSync } from "../gsc";
import { APP_URL, describeUserAgent, json, jsonPage, problem, projectOf, sessionCookie, settleDuePurchases, startPlanChange, startPurchase, walletHeaders, workspaceOf, type Ctx, type Route } from "../http";
import { CREDIT_PACKS, planValue, TIERS, type Tier } from "../plans";
import { DAY, hash } from "../random";
import { demoAssetData, demoLogoData, themesOf, type WsExt } from "../reports";
import { demoSanitiseCss, demoSanitiseFooter } from "../theme-style";
import { promptsOf, uuidFrom } from "../prompts";
import { state, type DemoWorkspace } from "../state";
import { accessOf } from "@/lib/permissions/can";

type Ext = WsExt & {
  apiKeys?: ApiKey[];
  audit?: AuditEvent[];
  autoTopup?: AutoTopup;
  addons?: DemoAddon[];
  domains?: CustomDomain[];
  deletionAt?: string | null;
  transfer?: OwnershipTransfer | null;
  /** A plan change the demo has accepted and not yet applied (STORY-184): a scheduled downgrade, or an upgrade awaiting its (simulated) webhook. */
  planChange?: { direction: "upgrade" | "downgrade"; target: Tier; effectiveAt: string | null } | null;
  /** STORY-077 D2: the keep choice for the scheduled downgrade; cleared with it. */
  /** STORY-185: the workspace's retention export; its status advances with time since the request (demo has no worker). */
  retentionExport?: { id: string; requestedAt: number; notBefore: string } | null;
  keepChoice?: { project_ids: string[]; prompt_ids: string[]; chosen_at: string } | null;
};

/**
 * Seeded dates that render as month-day text on pixel-tested routes (/settings/security, /settings/team). The pixel spec pins the day number but not the
 * month, so a value derived from Date.now() flips the baseline at a month boundary. These are fixed to the month the baselines were captured in
 * (2026-10-27): the Google link is 90 days before that, the passkey 40 days before.
 */
const PIN_OAUTH_LINKED = "2026-07-29T10:00:00.000Z";
const PIN_PASSKEY_ADDED = "2026-09-17T10:00:00.000Z";
const PIN_LAST_USED = "2026-10-26T10:00:00.000Z";

const ADDON_MAX_QUANTITY = 100;

/** What the demo holds per add-on; the wire shape (`Addon`) is derived from it. */
interface DemoAddon {
  key: AddonKind;
  quantity: number;
  monthly_usd: number;
}

/** Matches the API's step-up window: a strong authentication counts for five minutes. */
const STEP_UP_WINDOW_MS = 5 * 60_000;

function keysOf(ws: Ext): ApiKey[] {
  return (ws.apiKeys ??= [{ id: "key-1", name: "Reporting pipeline", key_prefix: "nk_live_7Q2c", permissions: ["workspace:read", "project:read", "tracking:read"], project_scope: null, created_by: "", last_used_at: PIN_LAST_USED, expires_at: null, revoked_at: null, created_at: new Date(Date.now() - 14 * 7 * 3_600_000).toISOString() }]);
}

const ROLES = ["admin", "manager", "analyst", "viewer"] as const;
const LEDGER_ACTION: Record<string, LedgerEntry["action_code"]> = {
  manual_scan: "manual_scan",
  prompt_activate: "prompt_activate",
  prompt_keep: "prompt_activate",
  aux_audit_manual: "aux_manual",
  visibility_scan: "lookup",
  prompt_research_run: "lookup",
  competitor_finder: "lookup",
  aux_audit_tool: "lookup",
  nlp_command: "nlp_command",
};

/** A demo audit row on the served shape: the actor is a type plus an id, the resource a type plus an id (no names). */
function auditRow(wsId: string, id: string, at: string, actor: { type: AuditEvent["actor_type"]; id: string | null }, action: string, target: string | null, category: AuditEvent["category"], severity: AuditEvent["severity"]): AuditEvent {
  return { id, occurred_at: at, actor_type: actor.type, actor_id: actor.id, action, category, resource_type: action.split(".")[0]!, resource_id: target ? uuidFrom(wsId, "audit-resource", target) : null, severity, request_id: `req_${id.slice(0, 12)}`, support_grant_id: null };
}

function auditOf(ws: Ext): AuditEvent[] {
  if (!ws.audit) {
    const now = Date.now();
    const person = (name: string) => ({ type: "user" as const, id: uuidFrom(ws.id, "audit-actor", name) });
    const row = (i: number, actor: string, action: string, target: string | null, category: AuditEvent["category"], severity: AuditEvent["severity"] = "info"): AuditEvent =>
      auditRow(ws.id, uuidFrom(ws.id, "audit", String(i)), new Date(now - i * 7 * 3_600_000).toISOString(), actor === "system" ? { type: "system", id: null } : person(actor), action, target, category, severity);
    ws.audit = [
      row(1, "Alex Rivera", "share_token.minted", "HubSpot CRM — client view", "data", "notice"),
      row(2, "Dana Kim", "task.completed", "Add JSON-LD Product featureList", "workspace"),
      row(3, "Alex Rivera", "member.role_changed", "Sam Patel → analyst", "security", "notice"),
      row(5, "Alex Rivera", "credits.purchased", "Agency vault · 5,000 credits", "billing"),
      row(6, "system", "session.reuse_detected", null, "security", "critical"),
      row(8, "Sam Patel", "session.signed_in", "passkey · Chrome on macOS", "security"),
      row(11, "system", "aux.audit_completed", "Zendesk Service Hub", "workspace"),
      row(13, "system", "retention.purge_failed", "raw captures", "data", "critical"),
      row(14, "Alex Rivera", "api_key.created", "Reporting pipeline", "security", "warning"),
    ];
  }
  return ws.audit;
}

export function audit(ws: DemoWorkspace, ctx: Ctx, action: string, target: string | null, category: AuditEvent["category"], severity: AuditEvent["severity"] = "info") {
  const actor = ctx.userId ? { type: "user" as const, id: ctx.userId } : { type: "system" as const, id: null };
  auditOf(ws as Ext).unshift(auditRow(ws.id, crypto.randomUUID(), new Date().toISOString(), actor, action, target, category, severity));
}

type PurgeSection = { from_days: number | null; to_days: number; cutoff: string; total: number; projects: { name: string; count: number; oldest: string; newest: string; projectId: string | null }[] };

/** What a pending shortening purges, per project (STORY-096 AC3). Rollup and attribution rows are DAYS and share the rollup window; raw rows are captures (STORY-185 scope). */
function purgeSections(ws: DemoWorkspace, d: NonNullable<DemoWorkspace["retentionDeferral"]>): { raw: PurgeSection | null; rollups: PurgeSection | null; attribution: PurgeSection | null } {
  const projects = [...state().projects.values()].filter((p) => p.workspaceId === ws.id).sort((a, b) => a.name.localeCompare(b.name));
  const win = (tier: Tier, key: string) => {
    const v = planValue(tier, key);
    return typeof v === "number" ? v : null; // "unlimited" and "not applicable" both read as no window
  };
  const section = (key: string, unit: "captures" | "days"): PurgeSection | null => {
    const to = win(ws.plan, key);
    const from = win(d.fromPlan, key);
    if (to === null || (from !== null && from <= to)) return null; // not a shortened window
    const cutoff = new Date(Date.parse(d.notBefore) - to * 86_400_000);
    const at = (daysBefore: number) => new Date(cutoff.getTime() - daysBefore * 86_400_000).toISOString();
    const rows: PurgeSection["projects"] = projects.map((p) => {
      const h = p.seed % 1000;
      const n = unit === "captures" ? 240 + h : 20 + (h % 90);
      return { name: p.name, count: n, oldest: at(unit === "captures" ? 30 + (h % 300) : n), newest: at(1), projectId: p.id };
    });
    if (unit === "captures") rows.push({ name: "Retired blog (deleted project)", count: 85, oldest: at(280), newest: at(120), projectId: null });
    return { from_days: from, to_days: to, cutoff: cutoff.toISOString(), total: rows.reduce((a, r) => a + r.count, 0), projects: rows };
  };
  return { raw: section("retention.raw_captures_days", "captures"), rollups: section("retention.rollups_days", "days"), attribution: section("retention.rollups_days", "days") };
}

/** Demo build time: requested, then building, then ready. A real export takes minutes; the demo takes seconds so the states can be seen. */
const EXPORT_BUILDING_AFTER_MS = 1_500;
const EXPORT_READY_AFTER_MS = 5_000;

/** The export as GET /billing/retention-export serves it. A deferral that moved since the request makes it `superseded` (not complete). */
function exportOf(ws: Ext): RetentionExport | null {
  const x = ws.retentionExport;
  if (!x) return null;
  const d = pendingDeferral(ws);
  const age = Date.now() - x.requestedAt;
  const status: RetentionExport["status"] = !d && Date.parse(x.notBefore) <= Date.now() ? "expired" : d && d.notBefore !== x.notBefore ? "superseded" : age < EXPORT_BUILDING_AFTER_MS ? "requested" : age < EXPORT_READY_AFTER_MS ? "building" : "ready";
  const ready = status === "ready";
  const sections = d ? purgeSections(ws, d) : null;
  const cov = (c: PurgeSection | null, id: string) => {
    const r = c?.projects.find((p) => p.projectId === id);
    return c && r ? { cutoff: c.cutoff, oldest: r.oldest, newest: r.newest, count: r.count } : null;
  };
  return {
    id: x.id,
    status,
    requested_at: new Date(x.requestedAt).toISOString(),
    expires_at: new Date(Math.min(Date.parse(x.notBefore), x.requestedAt + 14 * 86_400_000)).toISOString(),
    ready_at: ready ? new Date(x.requestedAt + EXPORT_READY_AFTER_MS).toISOString() : null,
    coverage: ready && sections
      ? {
          generated_at: new Date(x.requestedAt + EXPORT_READY_AFTER_MS).toISOString(),
          purge_not_before: x.notBefore,
          complete: true,
          projects: [...state().projects.values()]
            .filter((p) => p.workspaceId === ws.id)
            .map((p) => ({
              project_id: p.id,
              name: p.name,
              folder: `${p.slug}-${p.id.slice(0, 8)}`,
              raw_answers: sections.raw?.projects.find((r) => r.projectId === p.id) ? { ...cov(sections.raw, p.id)!, unreadable: 0 } : null,
              rollups: cov(sections.rollups, p.id),
              attribution: cov(sections.attribution, p.id),
            })),
        }
      : null,
    download_url: ready ? `${APP_URL}/api/retention-export/${x.id}/download` : null,
    error_code: null,
  };
}

function detail(ws: Ext): WorkspaceDetail {
  return {
    id: ws.id,
    name: ws.name,
    slug: ws.slug,
    region: ws.region,
    timezone: ws.timezone,
    org_type: ws.orgType,
    plan_key: ws.plan,
    entitlement_version: 1,
    status: ws.deletionAt ? "pending_deletion" : "active",
    created_at: new Date(ws.createdAt).toISOString(),
    updated_at: new Date(ws.createdAt).toISOString(),
    deletion_scheduled_at: ws.deletionAt ?? null,
    // STORY-096 AC3: null once the deferral has lapsed.
    retention_purge_not_before: pendingDeferral(ws)?.notBefore ?? null,
  };
}

/** A deferral still in force: its date has not passed. */
export function pendingDeferral(ws: DemoWorkspace): NonNullable<DemoWorkspace["retentionDeferral"]> | null {
  return ws.retentionDeferral && Date.parse(ws.retentionDeferral.notBefore) > Date.now() ? ws.retentionDeferral : null;
}

function addonsOf(ws: Ext): DemoAddon[] {
  return (ws.addons ??= [
    { key: "extra_project", quantity: 0, monthly_usd: 49 },
    { key: "extra_seat", quantity: 0, monthly_usd: 15 },
  ]);
}

/** `grant` as the API states it: an extra project always carries its own prompt slots (FR-CRD-05). */
function grantOf(ws: Ext, key: AddonKind): Addon["grant"] {
  if (key === "extra_seat") return { projects: 0, prompt_slots: 0, seats: 1, statement: "+1 seat" };
  const slots = Number(planValue(ws.plan, "prompts.max_per_project") ?? 0);
  return { projects: 1, prompt_slots: slots, seats: 0, statement: `+1 project with its own ${slots} prompt slots` };
}

/** Like the API (STORY-076b), the list is the purchasable catalog: one entry per kind, `quantity` 0 and null ids when none is held. */
function addonWire(ws: Ext, a: DemoAddon): Addon {
  const allowed = planValue(ws.plan, a.key === "extra_project" ? "projects.addon_allowed" : "seats.addon_allowed") === true;
  const held = a.quantity > 0;
  return { id: held ? uuidFrom(ws.id, "addon", a.key) : null, kind: a.key, display_name: a.key === "extra_seat" ? "Additional seat" : "Additional project", purchasable: allowed, quantity: a.quantity, unit_price_usd: a.monthly_usd.toFixed(2), grant: grantOf(ws, a.key), active_from: held ? new Date(ws.createdAt).toISOString() : null, active_until: null };
}

/**
 * The API answers 202 `pending` and the add-on lands when billing reconciles. The demo has no
 * billing webhook, so it applies the change at once and still answers `pending`.
 */
function addonChange(ws: Ext, key: AddonKind, requested: number): AddonChange {
  return { kind: key, status: "pending", quantity_requested: requested, effective: requested === 0 ? "period_end" : "immediate", effective_at: null, grant: grantOf(ws, key) };
}

/** The wallet's `auto_topup` member (GET /billing/wallet), off until configured. */
export function autoTopupOf(ws: DemoWorkspace): AutoTopup {
  return ((ws as Ext).autoTopup ??= { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false });
}

// ---- STORY-184: the in-app plan change. The demo stands in for Stripe: it prices the upgrade itself (the API never does) ----

const canChangePlan = (ws: DemoWorkspace, ctx: Ctx) => ws.members.some((m) => m.userId === ctx.userId && (m.role === "owner" || m.role === "admin"));
/** The API's gate for a read of billing state (`billing:read`), from the generated permission matrix. */
const canReadBilling = (ws: DemoWorkspace, ctx: Ctx) => accessOf(ws.members.find((m) => m.userId === ctx.userId)?.role, "billing:read") === "allow";
const periodEndOf = (wsId: string) => {
  const end = state().wallets.get(wsId)?.cycleEnd;
  return end ? new Date(`${end}T00:00:00.000Z`) : new Date(Date.now() + 30 * DAY);
};
const priceOf = (plan: Tier) => Number(planValue(plan, "price.monthly_usd") ?? 0);

/** The pending change as GET /billing/subscription reports it; an upgrade is pending only until the simulated webhook settles it. */
function pendingChange(ws: Ext): Subscription["pending_plan_change"] {
  const c = ws.planChange;
  if (!c) return null;
  if (c.direction === "upgrade" && !state().planChanges.has(ws.id)) {
    ws.planChange = null;
    return null;
  }
  return { direction: c.direction, target_plan_key: c.target, effective_at: c.effectiveAt };
}

/** What a downgrade names: structural usage over the target (blocking), then what is lost (informational). */
const mustReduce = (x: DowngradeExcessItem): boolean => x.kind === "structural" && x.effect === "must_reduce";

function excessFor(ws: Ext, target: Tier): DowngradeExcessItem[] {
  const out: DowngradeExcessItem[] = [];
  const projects = [...state().projects.values()].filter((p) => p.workspaceId === ws.id);
  const maxProjects = planValue(target, "projects.max");
  if (typeof maxProjects === "number" && projects.length > maxProjects) {
    const newest = [...projects].reverse().slice(0, projects.length - maxProjects);
    out.push({ kind: "structural", key: "projects.max", limit: maxProjects, current: projects.length, excess: projects.length - maxProjects, effect: "paused_at_period_end", items: newest.map((p) => ({ id: uuidFrom(ws.id, "project", p.id), name: String((p as { name?: string }).name ?? p.id) })) });
  }
  const maxSeats = planValue(target, "seats.max");
  if (typeof maxSeats === "number" && ws.members.length > maxSeats) out.push({ kind: "structural", key: "seats.max", limit: maxSeats, current: ws.members.length, excess: ws.members.length - maxSeats, effect: "must_reduce" });
  for (const key of ["exports.csv", "share_links.enabled", "integrations.gsc", "whitelabel.remove_branding"]) {
    const had = planValue(ws.plan, key);
    const has = planValue(target, key);
    if (had && !has) out.push({ kind: "feature_lost", key });
  }
  const rawNow = planValue(ws.plan, "retention.raw_captures_days");
  const rawThen = planValue(target, "retention.raw_captures_days");
  if (typeof rawNow === "number" && typeof rawThen === "number" && rawThen < rawNow) out.push({ kind: "retention_shortened", key: "retention.raw_captures_days", from_days: rawNow, to_days: rawThen });
  return out;
}

function previewOf(ws: Ext, target: Tier, atSeconds = Math.floor(Date.now() / 1000)): PlanChangePreview {
  const upgrade = TIERS.indexOf(target) > TIERS.indexOf(ws.plan);
  const end = periodEndOf(ws.id);
  const left = Math.max(0, Math.min(1, (end.getTime() - atSeconds * 1000) / (30 * DAY)));
  const due = upgrade ? ((priceOf(target) - priceOf(ws.plan)) * left).toFixed(2) : "0.00";
  const grant = Number(planValue(target, "credits.included_per_cycle") ?? 0) || 0;
  const had = Number(planValue(ws.plan, "credits.included_per_cycle") ?? 0) || 0;
  const exceeds = upgrade ? [] : excessFor(ws, target);
  const quote = upgrade ? { proration_date: atSeconds, amount_due_now: due, currency: "usd" } : null;
  return {
    direction: upgrade ? "upgrade" : "downgrade",
    current_plan_key: ws.plan,
    target_plan_key: target,
    billing_interval: "monthly",
    effective: upgrade ? "immediate" : "period_end",
    effective_at: upgrade ? null : end.toISOString(),
    amount_due_now: due,
    currency: "usd",
    quote,
    credit_estimate: { basis: "estimate", top_up_now: upgrade ? Math.round(Math.max(0, grant - had) * left) : 0, grant_at_next_cycle: grant },
    purchased_credits_kept: true,
    exceeds,
    // STORY-077: only a must_reduce entry (seats here) blocks; projects are paused at the period end.
    blocked_by: target === "free" ? "cancel_in_portal" : exceeds.some(mustReduce) ? "exceeds_limits" : null,
  };
}

/**
 * STORY-077 D2: the keep view for the scheduled downgrade, as GET /billing/subscription/change/keep answers it. The demo has
 * no capture history to rank by, so every row is "never active" and the default is the API's fallback: the oldest kept.
 */
function keepViewOf(ws: Ext, target: Tier, effectiveAt: string | null): DowngradeKeep {
  const cap = (key: string): number | null => {
    const v = planValue(target, key);
    return typeof v === "number" ? v : v === null || v === false ? 0 : null;
  };
  // As the API answers it (owner decision 2026-10-23): archived and person-paused projects use no slot, so every project
  // slot can be chosen.
  const projectsMax = cap("projects.max");
  const limits = { projects: projectsMax, projects_keepable: projectsMax, prompts_total: cap("prompts.max_total"), prompts_per_project: cap("prompts.max_per_project") };
  const projects = [...state().projects.values()]
    .filter((p) => p.workspaceId === ws.id)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((p) => ({
      id: uuidFrom(ws.id, "project", p.id),
      name: p.name,
      status: p.status,
      paused_by_downgrade: false,
      last_active_at: null,
      prompts: promptsOf(p)
        .filter((q) => q.status === "active")
        .map((q) => ({ id: q.id, text: q.text, status: "active" as const, paused_by_downgrade: false, last_active_at: null })),
    }));
  const keptProjects = limits.projects === null ? projects : projects.slice(0, limits.projects);
  const promptIds: string[] = [];
  for (const p of keptProjects) for (const q of limits.prompts_per_project === null ? p.prompts : p.prompts.slice(0, limits.prompts_per_project)) promptIds.push(q.id);
  return {
    target_plan_key: target,
    effective_at: effectiveAt,
    limits,
    projects,
    default: { project_ids: keptProjects.map((p) => p.id), prompt_ids: limits.prompts_total === null ? promptIds : promptIds.slice(0, limits.prompts_total) },
    choice: ws.keepChoice ?? null,
  };
}

/** The same checks as the API's validateKeepChoice; null when the choice fits. */
function keepRefusal(view: DowngradeKeep, body: { project_ids?: unknown; prompt_ids?: unknown }): string | null {
  const projectIds = Array.isArray(body.project_ids) ? (body.project_ids as string[]) : null;
  const promptIds = Array.isArray(body.prompt_ids) ? (body.prompt_ids as string[]) : null;
  if (!projectIds || !promptIds) return "project_ids and prompt_ids are required.";
  const chosen = new Set(projectIds);
  const projectOf = new Map(view.projects.flatMap((p) => p.prompts.map((q) => [q.id, p.id] as const)));
  if (projectIds.some((id) => !view.projects.some((p) => p.id === id))) return "Not a project that can be kept.";
  if (promptIds.some((id) => !chosen.has(projectOf.get(id) ?? ""))) return "Every prompt must be in a kept project.";
  const { limits } = view;
  if (limits.projects_keepable !== null && projectIds.length > limits.projects_keepable) return `The target plan keeps at most ${limits.projects_keepable} projects.`;
  const perProject = limits.prompts_per_project;
  if (perProject !== null && projectIds.some((id) => promptIds.filter((q) => projectOf.get(q) === id).length > perProject)) return `The target plan keeps at most ${perProject} prompts in one project.`;
  if (limits.prompts_total !== null && promptIds.length > limits.prompts_total) return `The target plan keeps at most ${limits.prompts_total} prompts in all.`;
  return null;
}

/** The refusals every route shares, in the API's order; null when the change may go ahead. */
function refuse(ws: Ext, ctx: Ctx, target: unknown): Response | null {
  if (!canChangePlan(ws, ctx)) return problem(403, "forbidden", "Changing the plan needs billing:write (owner or admin).");
  if (typeof target !== "string" || !TIERS.includes(target as Tier) || target === "enterprise" || target === ws.plan) return problem(400, "validation_failed", "Choose a different, self-serve plan.");
  if (ws.plan === "free") return problem(422, "precondition_unmet", "This workspace has no paid subscription to change.");
  if (pendingChange(ws)) return problem(409, "conflict", "A plan change is already pending.", { reason: "plan_change_pending" });
  return null;
}

const isOwner = (ws: DemoWorkspace, ctx: Ctx) => ws.members.some((m) => m.userId === ctx.userId && m.role === "owner");

/** Ceremonies minted by POST /v1/me/passkeys/options, keyed to the user they were minted for. */
const addCeremonies = new Map<string, string>();

export const settingsRoutes: Route[] = [
  // workspace
  [
    "GET",
    /^\/v1\/workspaces\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      return ws && ws.id === m[1] ? json(detail(ws)) : problem(404, "not_found", "Workspace not found.");
    },
  ],
  [
    "PATCH",
    /^\/v1\/workspaces\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!ws || ws.id !== m[1]) return problem(404, "not_found", "Workspace not found.");
      const b = ctx.body as { name?: string; timezone?: string; region?: string };
      if (b.region !== undefined && b.region !== ws.region) return problem(400, "validation_failed", "Region is fixed when the workspace is created.");
      if (b.name !== undefined) {
        if (!b.name.trim() || b.name.length > 80) return problem(400, "validation_failed", "Name must be 1–80 characters.");
        ws.name = b.name.trim();
      }
      if (b.timezone !== undefined) {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: b.timezone });
        } catch {
          return problem(400, "validation_failed", "Unknown timezone.");
        }
        ws.timezone = b.timezone;
      }
      audit(ws, ctx, "workspace.updated", ws.name, "workspace");
      return json(detail(ws));
    },
  ],
  [
    "DELETE",
    /^\/v1\/workspaces\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!ws || ws.id !== m[1]) return problem(404, "not_found", "Workspace not found.");
      if (!isOwner(ws, ctx)) return problem(403, "forbidden", "Only the owner can delete the workspace.");
      if ((ctx.body as { confirm_slug?: string })?.confirm_slug !== ws.slug) return problem(400, "validation_failed", "Type the workspace slug to confirm.");
      ws.deletionAt = new Date(Date.now() + 30 * DAY).toISOString();
      audit(ws, ctx, "workspace.deletion_scheduled", ws.name, "security", "warning");
      return json(detail(ws), 202);
    },
  ],
  [
    "POST",
    /^\/v1\/workspaces\/([^/]+)\/transfer-ownership$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!ws || ws.id !== m[1]) return problem(404, "not_found", "Workspace not found.");
      if (!isOwner(ws, ctx)) return problem(403, "forbidden", "Only the owner can transfer ownership.");
      const strongAt = ctx.sid ? state().sessions.get(ctx.sid)?.strongAt : undefined;
      if (!strongAt || Date.now() - strongAt > STEP_UP_WINDOW_MS) return problem(401, "step_up_required", "Confirm it’s you to transfer ownership.", { methods: ["webauthn", "email_otp"] });
      const body = (ctx.body ?? {}) as Record<string, unknown>;
      const to = body.recipient_id;
      if (typeof to !== "string" || Object.keys(body).length !== 1) return problem(400, "validation_failed", "recipient_id is required.", { issues: [{ path: ["recipient_id"], message: "Required" }] });
      const now = Date.now();
      if (ws.transfer?.state === "awaiting_acceptance" && Date.parse(ws.transfer.expires_at) > now) return problem(409, "conflict", "an ownership transfer is already awaiting acceptance", { reason: "transfer_already_pending" });
      const target = ws.members.find((x) => x.userId === to && x.role === "admin");
      if (!target) return problem(409, "conflict", "the recipient must be an active admin of this workspace", { reason: "recipient_not_admin" });
      ws.transfer = {
        workspace_id: ws.id,
        state: "awaiting_acceptance",
        initiated_by: ctx.userId ?? "",
        recipient_id: to,
        initiated_at: new Date(now).toISOString(),
        expires_at: new Date(now + 7 * DAY).toISOString(),
        resolved_at: null,
      };
      audit(ws, ctx, "ownership.transfer_requested", state().users.get(to)?.name ?? to, "security", "warning");
      return json(ws.transfer);
    },
  ],
  // members
  [
    "PATCH",
    /^\/v1\/members\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const member = ws.members.find((x) => `mem-${x.userId}` === m[1]);
      if (!member) return problem(404, "not_found", "Member not found.");
      if (member.role === "owner") return problem(409, "conflict", "Change the owner through an ownership transfer.");
      const role = (ctx.body as { role?: string }).role;
      if (!role || !ROLES.includes(role as never)) return problem(400, "validation_failed", "Unknown role.");
      member.role = role as (typeof ROLES)[number];
      audit(ws, ctx, "member.role_changed", `${state().users.get(member.userId)?.name} → ${role}`, "security", "notice");
      return json({ id: m[1], role });
    },
  ],
  [
    "DELETE",
    /^\/v1\/members\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const i = ws.members.findIndex((x) => `mem-${x.userId}` === m[1]);
      if (i < 0) return problem(404, "not_found", "Member not found.");
      if (ws.members[i]!.role === "owner") return problem(409, "conflict", "The owner cannot be removed.");
      audit(ws, ctx, "member.removed", state().users.get(ws.members[i]!.userId)?.name ?? null, "security", "notice");
      ws.members.splice(i, 1);
      return json(null);
    },
  ],
  [
    "GET",
    /^\/v1\/workspaces\/([^/]+)\/invitations$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!ws || ws.id !== m[1]) return problem(404, "not_found", "Workspace not found.");
      return json(ws.invitations.map((i) => ({ id: i.id, workspace_id: ws.id, email: i.email, role: i.role, project_scope: null, expires_at: new Date(Date.now() + 7 * DAY).toISOString(), created_at: new Date().toISOString() })));
    },
  ],
  [
    "DELETE",
    /^\/v1\/workspaces\/([^/]+)\/invitations\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const i = ws.invitations.findIndex((x) => x.id === m[2]);
      if (i < 0) return problem(404, "not_found", "Invitation not found.");
      ws.invitations.splice(i, 1);
      return json(null);
    },
  ],
  // api keys — secret returned once; create needs a fresh step-up (NEW-D-4)
  [
    "GET",
    /^\/v1\/api-keys$/,
    (ctx) => jsonPage(keysOf(workspaceOf(ctx) as Ext), ctx.url),
  ],
  [
    "POST",
    /^\/v1\/api-keys$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const strongAt = ctx.sid ? state().sessions.get(ctx.sid)?.strongAt : undefined;
      if (!strongAt || Date.now() - strongAt > STEP_UP_WINDOW_MS) return problem(401, "step_up_required", "Confirm it’s you to create an API key.", { methods: ["webauthn", "email_otp"] });
      const body = (ctx.body ?? {}) as Record<string, unknown>;
      // .strict(): the contract has no other fields (the pre-contract `label` is refused).
      const extra = Object.keys(body).filter((k) => !["name", "permissions", "project_scope", "expires_at"].includes(k));
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const permissions = Array.isArray(body.permissions) ? (body.permissions as string[]) : ["workspace:read", "project:read", "tracking:read"];
      if (extra.length || !name || permissions.some((p) => !/^[a-z_]+:[a-z_]+$/.test(p))) return problem(400, "validation_failed", "Name the key and give it valid permissions.", { issues: extra.map((k) => ({ path: [k], message: "unrecognized key" })) });
      const max = planValue(ws.plan, "api.keys_max");
      const keys = keysOf(ws);
      const activeCount = keys.filter((k) => !k.revoked_at).length;
      if (max === 0) return problem(403, "feature_not_in_plan", "API keys are not in your plan.", { key: "api.keys_max", min_plan: "business" });
      if (typeof max === "number" && activeCount >= max) return problem(403, "entitlement_exceeded", `Your plan allows ${max} API keys.`, { key: "api.keys_max", limit: max, current: activeCount });
      const secret = `nk_live_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/[^A-Za-z0-9]/g, "")}`;
      const key: ApiKey = { id: crypto.randomUUID(), name, key_prefix: secret.slice(0, 12), permissions, project_scope: null, created_by: ctx.userId ?? "", last_used_at: null, expires_at: null, revoked_at: null, created_at: new Date().toISOString() };
      keys.unshift(key);
      audit(ws, ctx, "api_key.created", name, "security", "warning");
      return json({ key, secret }, 201);
    },
  ],
  [
    "DELETE",
    /^\/v1\/api-keys\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const key = keysOf(ws).find((k) => k.id === m[1]);
      if (!key) return problem(404, "not_found", "Key not found.");
      if (!key.revoked_at) {
        key.revoked_at = new Date().toISOString(); // soft, idempotent: a second revoke keeps the first timestamp
        audit(ws, ctx, "api_key.revoked", key.name, "security", "notice");
      }
      return json(key);
    },
  ],
  // audit log
  [
    "GET",
    /^\/v1\/audit-log$/,
    (ctx) => {
      const q = ctx.url.searchParams;
      const all = auditOf(workspaceOf(ctx) as Ext).filter((e) => (!q.get("category") || e.category === q.get("category")) && (!q.get("actor_id") || e.actor_id === q.get("actor_id")) && (!q.get("severity") || e.severity === q.get("severity")) && (!q.get("action") || e.action.startsWith(q.get("action")!)));
      // The cursor is opaque to the client: here, the offset of the next row.
      const limit = Math.min(200, Math.max(1, Number(q.get("limit")) || 50));
      const from = Number(q.get("cursor") ? atob(q.get("cursor")!) : 0) || 0;
      const next = from + limit < all.length ? btoa(String(from + limit)) : null;
      return json(all.slice(from, from + limit), 200, {}, { cursor_next: next, has_more: next !== null, limit });
    },
  ],
  // billing
  [
    "GET",
    /^\/v1\/billing\/wallet\/ledger$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      settleDuePurchases(ws.id);
      const q = ctx.url.searchParams;
      const actor = (ctx.userId && state().users.get(ctx.userId)?.name) || null;
      const rows: LedgerEntry[] = (state().ledgers.get(ws.id) ?? []).map((r) => {
        const raw = r as { id: string; entry_type: LedgerEntry["entry_type"]; action_code: string | null; credits: number; project_id?: string | null; reference_type?: string | null; reason?: string | null; occurred_at: string; included_after: number; purchased_after: number; reserved_after: number };
        return {
          id: raw.id,
          entry_type: raw.entry_type,
          action_code: raw.action_code ? (LEDGER_ACTION[raw.action_code] ?? "other") : null,
          credits: raw.credits,
          bucket: raw.entry_type === "commit" ? "included" : null,
          included_after: raw.included_after,
          purchased_after: raw.purchased_after,
          reserved_after: raw.reserved_after,
          actor_id: ctx.userId,
          actor_pseudonym: actor,
          actor_type: raw.action_code ? "user" : "system",
          project_id: raw.project_id ?? null,
          reference_type: raw.reference_type ?? null,
          reference_id: null,
          unit_detail: null,
          reason: raw.reason ?? raw.action_code,
          occurred_at: raw.occurred_at,
        } as LedgerEntry;
      });
      const seed: LedgerEntry[] = [
        { id: "seed-grant", entry_type: "grant", action_code: null, credits: Number(planValue(ws.plan, "credits.included_per_cycle") ?? 0), bucket: "included", included_after: 3000, purchased_after: 1082, reserved_after: 0, actor_id: null, actor_pseudonym: null, actor_type: "system", project_id: null, reference_type: "cycle", reference_id: null, unit_detail: null, reason: "cycle grant", occurred_at: new Date(Date.now() - 6 * DAY).toISOString() } as LedgerEntry,
        { id: "seed-scan", entry_type: "commit", action_code: "manual_scan", credits: -500, bucket: "included", included_after: 2500, purchased_after: 1082, reserved_after: 0, actor_id: ctx.userId, actor_pseudonym: actor, actor_type: "user", project_id: [...state().projects.values()].find((p) => p.slug === "hubspot-crm")?.id ?? null, reference_type: "run", reference_id: null, unit_detail: { prompts: 47, engines: 6, cells_charged: 241, cells_cached: 41 }, reason: null, occurred_at: new Date(Date.now() - 4 * DAY).toISOString() } as LedgerEntry,
      ];
      const all = [...rows, ...seed].filter((e) => (!q.get("action") || e.action_code === q.get("action")) && (!q.get("project_id") || e.project_id === q.get("project_id")) && (!q.get("entry_type") || e.entry_type === q.get("entry_type")) && (!q.get("from") || e.occurred_at >= q.get("from")!) && (!q.get("to") || e.occurred_at <= `${q.get("to")}T23:59:59Z`));
      return json(all);
    },
  ],
  ["GET", /^\/v1\/billing\/credit-packs$/, () => json(CREDIT_PACKS.map((p) => ({ ...p, min_plan_key: p.key === "agency_vault" ? "growth" : null })), 200, {}, { cursor_next: null, has_more: false, limit: 50 })],
  [
    "POST",
    /^\/v1\/billing\/credit-packs\/([^/]+)\/purchase$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx)!;
      const pack = CREDIT_PACKS.find((p) => p.key === m[1]);
      if (!pack) return problem(404, "not_found", "Unknown pack.");
      // DEMO: mirrors the contract. The purchase is PENDING and the response carries no credits; they
      // land later, as the verified Stripe webhook would settle them (lib/demo/http.ts startPurchase).
      const purchaseId = startPurchase(ws.id, pack);
      audit(ws, ctx, "credits.purchase_started", `${pack.key} · ${pack.credits} credits`, "billing");
      return json({ purchase_id: purchaseId, status: "pending", checkout_url: `/settings/billing?credit_pack=success&demo_purchase=${purchaseId}` }, 200, walletHeaders(ws.id));
    },
  ],
  [
    "PUT",
    /^\/v1\/billing\/wallet\/auto-topup$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const b = ctx.body as Partial<Pick<AutoTopup, "enabled" | "pack_key" | "threshold" | "max_per_cycle">>;
      if (b.enabled) {
        if (!b.pack_key || !CREDIT_PACKS.some((p) => p.key === b.pack_key)) return problem(400, "validation_failed", "Pick a pack.");
        if (!b.threshold || b.threshold < 1) return problem(400, "validation_failed", "Set the balance that triggers a top-up.");
        if (!b.max_per_cycle || b.max_per_cycle < 1 || b.max_per_cycle > 10) return problem(400, "validation_failed", "Cap top-ups at 1–10 per cycle.");
      }
      ws.autoTopup = { enabled: !!b.enabled, pack_key: b.enabled ? b.pack_key! : null, threshold: b.enabled ? b.threshold! : null, max_per_cycle: b.enabled ? b.max_per_cycle! : null, used_this_cycle: ws.autoTopup?.used_this_cycle ?? 0, trigger_active: false };
      audit(ws, ctx, b.enabled ? "auto_topup.enabled" : "auto_topup.disabled", null, "billing", "notice");
      return json(ws.autoTopup);
    },
  ],
  [
    "GET",
    /^\/v1\/billing\/invoices$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const price = planValue(ws.plan, "price.monthly_usd");
      const d = new Date();
      const rows: Invoice[] = [1, 2, 3].map((i) => {
        const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
        const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i + 1, 1));
        const total = typeof price === "number" ? `${price}.00` : "0.00";
        return { id: uuidFrom(ws.id, "invoice", i), number: `APX-${start.getUTCFullYear()}${String(start.getUTCMonth() + 1).padStart(2, "0")}`, status: "paid", subtotal: total, addon_amount: "0.00", credit_pack_amount: "0.00", total, currency: "usd", period_start: start.toISOString(), period_end: end.toISOString(), hosted_invoice_url: null, pdf_url: null, paid_at: end.toISOString() };
      });
      return jsonPage(rows, ctx.url);
    },
  ],
  [
    "GET",
    /^\/v1\/billing\/addons$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      return json(addonsOf(ws).map((a) => addonWire(ws, a)), 200, {}, { cursor_next: null, has_more: false, limit: 50 });
    },
  ],
  // personal security (contract: /me/passkeys, /me/oauth)
  // sign out every other session of this user; a fresh step-up, idempotent, this session stays (STORY-018)
  [
    "POST",
    /^\/v1\/me\/sessions\/revoke-others$/,
    (ctx) => {
      if (!ctx.userId || !ctx.sid) return problem(401, "unauthenticated", "Sign in to continue.");
      const strongAt = state().sessions.get(ctx.sid)?.strongAt;
      if (!strongAt || Date.now() - strongAt > STEP_UP_WINDOW_MS) return problem(401, "step_up_required", "Confirm it’s you to sign out your other sessions.", { methods: ["webauthn", "email_otp"] });
      let revoked = 0;
      for (const [sid, sess] of state().sessions) {
        if (sid !== ctx.sid && sess.userId === ctx.userId) {
          state().sessions.delete(sid);
          revoked += 1;
        }
      }
      return json({ revoked_count: revoked } satisfies RevokeOtherSessionsResult);
    },
  ],
  // STORY-096 AC4: the caller's own live sessions, newest first. Browser, OS and device class only: never the raw header, never an IP.
  [
    "GET",
    /^\/v1\/me\/sessions$/,
    (ctx) => {
      if (!ctx.userId || !ctx.sid) return problem(401, "unauthenticated", "Sign in to continue.");
      const mine = [...state().sessions.entries()].filter(([sid, x]) => x.userId === ctx.userId && (x.seeded || sid === ctx.sid)); // fixtures plus this one; other logins are not listed
      const rows: MySession[] = mine
        .map(([sid, x]) => ({ id: x.id ?? sid, ...describeUserAgent(x.ua), created_at: new Date(x.createdAt ?? 0).toISOString(), last_active_at: new Date(x.lastActiveAt ?? x.createdAt ?? 0).toISOString(), current: sid === ctx.sid }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return json(rows, 200, {}, { cursor_next: null, has_more: false, limit: 50 });
    },
  ],
  // STORY-096 AC7: end ONE own session. Same fresh step-up as revoke-others, checked before the lookup. Not yours and unknown are one 404. Ending the current one is a logout.
  [
    "DELETE",
    /^\/v1\/me\/sessions\/([^/]+)$/,
    (ctx, m) => {
      if (!ctx.userId || !ctx.sid) return problem(401, "unauthenticated", "Sign in to continue.");
      const strongAt = state().sessions.get(ctx.sid)?.strongAt;
      if (!strongAt || Date.now() - strongAt > STEP_UP_WINDOW_MS) return problem(401, "step_up_required", "Confirm it’s you to sign out this session.", { methods: ["webauthn", "email_otp"] });
      const hit = [...state().sessions.entries()].find(([sid, x]) => x.userId === ctx.userId && (x.id ?? sid) === m[1]);
      if (!hit) return problem(404, "not_found", "No such session.");
      state().sessions.delete(hit[0]);
      return json(null, 200, hit[0] === ctx.sid ? { "set-cookie": sessionCookie(null) } : {});
    },
  ],
  [
    "GET",
    /^\/v1\/me\/passkeys$/,
    (ctx) => {
      const u = ctx.userId ? (state().users.get(ctx.userId) as { passkeys?: object[] } | undefined) : undefined;
      return json((u ? (u.passkeys ??= [{ id: "pk-1", device_label: "MacBook Pro · Touch ID", authenticator_attachment: "platform", transports: ["internal"], last_used_at: PIN_LAST_USED, created_at: PIN_PASSKEY_ADDED }]) : []));
    },
  ],
  // add a passkey (in-memory): options mints a ceremony for THIS user, verify adds the row
  [
    "POST",
    /^\/v1\/me\/passkeys\/options$/,
    (ctx) => {
      const id = crypto.randomUUID();
      addCeremonies.set(id, ctx.userId ?? "");
      return json({ ceremony_id: id, options: { challenge: "ZGVtbw", rp: { id: "localhost" } } }, 201);
    },
  ],
  [
    "POST",
    /^\/v1\/me\/passkeys\/verify$/,
    (ctx) => {
      const cid = (ctx.body as { ceremony_id?: string }).ceremony_id ?? "";
      if (!ctx.userId || addCeremonies.get(cid) !== ctx.userId) return problem(400, "validation_failed", "passkey registration could not be verified");
      addCeremonies.delete(cid);
      const u = state().users.get(ctx.userId) as { passkeys?: object[] };
      (u.passkeys ??= []).push({ id: crypto.randomUUID(), device_label: "This device", authenticator_attachment: "platform", transports: ["internal"], last_used_at: null, created_at: new Date().toISOString() });
      return json(null);
    },
  ],
  [
    "PATCH",
    /^\/v1\/me\/passkeys\/([^/]+)$/,
    (ctx, m) => {
      const label = (ctx.body as { device_label?: unknown }).device_label;
      if (typeof label !== "string" || label.length < 1 || label.length > 100) return problem(400, "validation_failed", "device_label must be 1 to 100 characters.");
      const u = state().users.get(ctx.userId ?? "") as { passkeys?: { id: string; device_label: string | null }[] } | undefined;
      const k = u?.passkeys?.find((x) => x.id === m[1]);
      if (!k) return problem(403, "forbidden", "Not your passkey.");
      k.device_label = label;
      return json(null);
    },
  ],
  [
    "DELETE",
    /^\/v1\/me\/passkeys\/([^/]+)$/,
    (ctx, m) => {
      const u = state().users.get(ctx.userId ?? "") as { passkeys?: { id: string }[] } | undefined;
      const i = u?.passkeys?.findIndex((k) => k.id === m[1]) ?? -1;
      if (i < 0) return problem(404, "not_found", "Passkey not found.");
      if (u!.passkeys!.length <= 1) return problem(409, "conflict", "Cannot remove the last remaining credential.");
      u!.passkeys!.splice(i, 1);
      return json(null);
    },
  ],
  [
    "GET",
    /^\/v1\/me\/oauth$/,
    (ctx) => {
      const u = state().users.get(ctx.userId ?? "") as { oauth?: object[] } | undefined;
      return json(u ? (u.oauth ??= [{ provider: "google", last_used_at: PIN_LAST_USED, created_at: PIN_OAUTH_LINKED }]) : []);
    },
  ],
  [
    "DELETE",
    /^\/v1\/me\/oauth\/(google|github|microsoft)$/,
    (ctx, m) => {
      const u = state().users.get(ctx.userId ?? "") as { oauth?: { provider: string }[]; passkeys?: object[] } | undefined;
      if (!u?.oauth?.some((o) => o.provider === m[1])) return problem(404, "not_found", "Not linked.");
      if ((u.passkeys?.length ?? 0) === 0 && u.oauth.length === 1) return problem(409, "conflict", "Keep at least one way to sign in — add a passkey first.");
      u.oauth = u.oauth.filter((o) => o.provider !== m[1]);
      return json(null);
    },
  ],
  [
    "POST",
    /^\/v1\/billing\/addons$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const { kind, quantity } = ctx.body as { kind?: string; quantity?: number };
      const key = kind === "extra_project" || kind === "extra_seat" ? kind : null;
      if (!key || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) return problem(400, "validation_failed", "Send an add-on kind and a whole quantity of at least 1.");
      const allowed = key === "extra_project" ? planValue(ws.plan, "projects.addon_allowed") : planValue(ws.plan, "seats.addon_allowed");
      if (allowed !== true) return problem(403, "feature_not_in_plan", "That add-on isn't available on your plan.", { key: key === "extra_seat" ? "seats.addon_allowed" : "projects.addon_allowed", min_plan: key === "extra_seat" ? "starter" : "growth" });
      const a = addonsOf(ws).find((x) => x.key === key)!;
      // `quantity` is the number of units to ADD (the API adds on POST); the response carries the resulting total.
      if (a.quantity + quantity > ADDON_MAX_QUANTITY) return problem(422, "validation_failed", `A workspace can hold at most ${ADDON_MAX_QUANTITY} of one add-on.`);
      a.quantity += quantity;
      audit(ws, ctx, "addon.added", key, "billing");
      return json(addonChange(ws, key, a.quantity), 202);
    },
  ],
  [
    "DELETE",
    /^\/v1\/billing\/addons\/([a-z_]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const a = addonsOf(ws).find((x) => x.key === m[1]);
      if (!a || a.quantity === 0) return problem(404, "not_found", "Nothing to remove.");
      a.quantity = 0;
      audit(ws, ctx, "addon.removed", m[1]!, "billing");
      return json(addonChange(ws, a.key, 0), 202);
    },
  ],
  [
    "GET",
    /^\/v1\/billing\/usage$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const cap = planValue(ws.plan, "exports.pdf_per_cycle");
      const now = new Date();
      const day = `${ws.id}|${now.toISOString().slice(0, 10)}`;
      const lookupsCap = planValue(ws.plan, "credits.lookups_per_day_max");
      const nlpCap = planValue(ws.plan, "credits.nlp_parses_per_day_max");
      const body: BillingUsage = {
        period_start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
        pdf_exports: { used: ws.pdfUsed ?? 0, cap: typeof cap === "number" ? cap : null },
        share_links_active: (ws.shareTokens ?? []).filter((t) => !t.revoked_at).length,
        // STORY-096 AC15: the daily caps; `cap: null` is "no cap on this plan". They reset at the next UTC midnight.
        daily_lookups: { used: state().dailyLookups.get(day) ?? 0, cap: typeof lookupsCap === "number" ? lookupsCap : null },
        daily_nlp_parses: { used: state().dailyNlpParses.get(day) ?? 0, cap: typeof nlpCap === "number" ? nlpCap : null },
        daily_resets_at: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString(),
      };
      return json(body);
    },
  ],
  // STORY-096 AC3 (decision 100(h)): what a PENDING shortening will purge, per project. owner/admin (billing:read). All null with no deferral in force.
  [
    "GET",
    /^\/v1\/billing\/retention-purge$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      if (!canReadBilling(ws, ctx)) return problem(403, "forbidden", "Retention purge details need billing:read (owner or admin).");
      const d = pendingDeferral(ws);
      if (!d) return json({ purge_not_before: null, raw: null, rollups: null, attribution: null });
      const strip = (x: PurgeSection | null) => (x ? { ...x, projects: x.projects.map(({ projectId: _p, ...rest }) => rest) } : null);
      const { raw, rollups, attribution } = purgeSections(ws, d);
      return json({ purge_not_before: d.notBefore, raw: strip(raw), rollups: strip(rollups), attribution: strip(attribution) });
    },
  ],
  // STORY-185: the retention export. `available` only while a deferral is pending. owner/admin (billing:read to see, billing:write to request).
  [
    "GET",
    /^\/v1\/billing\/retention-export$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!canReadBilling(ws, ctx)) return problem(403, "forbidden", "The retention export needs billing:read (owner or admin).");
      const d = pendingDeferral(ws);
      return json({ available: !!d, purge_not_before: d?.notBefore ?? null, export: exportOf(ws) });
    },
  ],
  // 202; a fresh step-up like export:data; a ready export for the same deferral is answered as it is; superseded, expired and failed ones are replaced.
  [
    "POST",
    /^\/v1\/billing\/retention-export$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      if (accessOf(ws.members.find((m) => m.userId === ctx.userId)?.role, "billing:write") !== "allow") return problem(403, "forbidden", "Requesting the retention export needs billing:write (owner or admin).");
      const strongAt = ctx.sid ? state().sessions.get(ctx.sid)?.strongAt : undefined;
      if (!strongAt || Date.now() - strongAt > STEP_UP_WINDOW_MS) return problem(401, "step_up_required", "Confirm it’s you to export your data.", { methods: ["webauthn", "email_otp"] });
      const d = pendingDeferral(ws);
      if (!d) return problem(409, "precondition_unmet", "No retention purge is pending, so there is nothing to export.");
      const cur = exportOf(ws);
      if (cur && (cur.status === "requested" || cur.status === "building" || cur.status === "ready")) return json(cur, 202);
      ws.retentionExport = { id: crypto.randomUUID(), requestedAt: Date.now(), notBefore: d.notBefore };
      audit(ws, ctx, "billing.retention_export.requested", ws.name, "billing");
      return json(exportOf(ws), 202);
    },
  ],
  // The API answers 302 to a 15-minute presign. The demo has no object store, so it answers the bytes: the manifest, honestly named.
  [
    "GET",
    /^\/v1\/billing\/retention-export\/([^/]+)\/download$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!canReadBilling(ws, ctx)) return problem(403, "forbidden", "The retention export needs billing:read (owner or admin).");
      const x = exportOf(ws);
      if (!x || x.id !== m[1] || x.status === "expired") return problem(404, "not_found", "Export not found.");
      if (x.status !== "ready") return problem(503, "degraded", "The export is not ready.");
      const manifest = JSON.stringify({ note: "Demo manifest: the demo has no object store, so this is the coverage, not the data.", generated_at: x.ready_at, coverage: x.coverage }, null, 2);
      return new Response(manifest, { status: 200, headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="retention-export-demo-manifest.json"' } });
    },
  ],
  [
    "GET",
    /^\/v1\/billing\/subscription$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const start = new Date(periodEndOf(ws.id).getTime() - 30 * DAY);
      const body: Subscription = {
        plan_key: ws.plan,
        billing_interval: "monthly",
        status: "active",
        provider: ws.plan === "free" ? "none" : "stripe",
        current_period_start: start.toISOString(),
        current_period_end: periodEndOf(ws.id).toISOString(),
        trial_ends_at: null,
        cancel_at_period_end: false,
        seats_purchased: 1,
        projects_purchased: 0,
        pending_plan_change: pendingChange(ws),
      };
      return json(body);
    },
  ],
  [
    "POST",
    /^\/v1\/billing\/subscription\/change\/preview$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const target = (ctx.body as { plan_key?: unknown } | undefined)?.plan_key;
      const refused = refuse(ws, ctx, target);
      if (refused) return refused;
      audit(ws, ctx, "billing.plan_change.previewed", String(target), "billing");
      return json(previewOf(ws, target as Tier));
    },
  ],
  [
    "POST",
    /^\/v1\/billing\/subscription\/change$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const body = (ctx.body ?? {}) as { plan_key?: unknown; quote?: { proration_date?: number; amount_due_now?: string; currency?: string } };
      const refused = refuse(ws, ctx, body.plan_key);
      if (refused) return refused;
      const target = body.plan_key as Tier;
      if (target === "free") return problem(422, "precondition_unmet", "Moving to Free is a cancellation: cancel at period end in the billing portal.", { reason: "cancel_in_portal" });
      const upgrade = TIERS.indexOf(target) > TIERS.indexOf(ws.plan);
      if (upgrade) {
        if (!body.quote || !Number.isInteger(body.quote.proration_date)) return problem(400, "validation_failed", "An upgrade needs the quote from the preview.");
        // Like the API, it re-prices at the quoted instant and compares exactly: a different amount is refused and nothing is charged.
        const fresh = previewOf(ws, target, body.quote.proration_date).quote!;
        if (body.quote.amount_due_now !== fresh.amount_due_now) return problem(409, "conflict", "The price changed since the preview.", { reason: "quote_changed" });
        startPlanChange(ws.id, target);
        ws.planChange = { direction: "upgrade", target, effectiveAt: null };
        audit(ws, ctx, "billing.plan_change.requested", target, "billing", "notice");
        return json({ status: "pending", direction: "upgrade", target_plan_key: target, effective: "immediate", effective_at: null }, 202);
      }
      const excess = excessFor(ws, target).filter(mustReduce);
      if (excess.length > 0) return problem(409, "conflict", "Usage is above the target plan's limits.", { reason: "downgrade_exceeds_limits", excess });
      const effectiveAt = periodEndOf(ws.id).toISOString();
      ws.planChange = { direction: "downgrade", target, effectiveAt };
      ws.keepChoice = null;
      audit(ws, ctx, "billing.plan_change.requested", target, "billing", "notice");
      return json({ status: "pending", direction: "downgrade", target_plan_key: target, effective: "period_end", effective_at: effectiveAt }, 202);
    },
  ],
  [
    "DELETE",
    /^\/v1\/billing\/subscription\/change$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!canChangePlan(ws, ctx)) return problem(403, "forbidden", "Changing the plan needs billing:write (owner or admin).");
      const c = pendingChange(ws);
      if (!c) return problem(409, "conflict", "No plan change is pending.", { reason: "plan_change_not_pending" });
      // Only a scheduled downgrade can be cancelled; an upgrade that is being charged is not.
      if (c.direction === "upgrade") return problem(409, "conflict", "A plan change is already pending.", { reason: "plan_change_pending" });
      ws.planChange = null;
      ws.keepChoice = null;
      audit(ws, ctx, "billing.plan_change.cancelled", c.target_plan_key, "billing");
      return json({ status: "cancelled", target_plan_key: c.target_plan_key });
    },
  ],
  // STORY-077 D2: the keep choice for a scheduled downgrade.
  [
    "GET",
    /^\/v1\/billing\/subscription\/change\/keep$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!canReadBilling(ws, ctx)) return problem(403, "forbidden", "Reading the keep choice needs billing:read (owner or admin).");
      const c = pendingChange(ws);
      if (!c || c.direction !== "downgrade") return problem(409, "conflict", "No downgrade is pending.", { reason: "plan_change_not_pending" });
      return json(keepViewOf(ws, c.target_plan_key as Tier, c.effective_at));
    },
  ],
  [
    "PUT",
    /^\/v1\/billing\/subscription\/change\/keep$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      if (!canChangePlan(ws, ctx)) return problem(403, "forbidden", "Choosing what to keep needs billing:write (owner or admin).");
      const c = pendingChange(ws);
      if (!c || c.direction !== "downgrade") return problem(409, "conflict", "No downgrade is pending.", { reason: "plan_change_not_pending" });
      const body = (ctx.body ?? {}) as { project_ids?: unknown; prompt_ids?: unknown };
      const refused = keepRefusal(keepViewOf(ws, c.target_plan_key as Tier, c.effective_at), body);
      if (refused) return problem(400, "validation_failed", refused);
      ws.keepChoice = { project_ids: body.project_ids as string[], prompt_ids: body.prompt_ids as string[], chosen_at: new Date().toISOString() };
      audit(ws, ctx, "billing.plan_change.keep_chosen", c.target_plan_key, "billing");
      return json(keepViewOf(ws, c.target_plan_key as Tier, c.effective_at));
    },
  ],
  ["POST", /^\/v1\/billing\/portal-session$/, () => json({ portal_url: "https://billing.stripe.com/p/session/demo" })],
  // integrations: Search Console is per project and addressed by connection id (STORY-115)
  [
    "POST",
    /^\/v1\/integrations\/gsc\/oauth\/start$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      if (planValue(ws.plan, "integrations.gsc") !== true) return problem(403, "feature_not_in_plan", "Search Console is not in your plan.", { key: "integrations.gsc", min_plan: "growth" });
      const b = (ctx.body ?? {}) as { project_id?: unknown; property_url?: unknown };
      const p = typeof b.project_id === "string" ? projectOf(ctx, b.project_id) : null;
      if (!p || typeof b.property_url !== "string") return problem(422, "validation_failed", "project_id and property_url are required.");
      const type = propertyMatches(b.property_url, p.rootDomain);
      if (!type) return problem(422, "validation_failed", "that Search Console property does not belong to this project's domain");
      // The demo has no Google: consent is taken as given and the connection starts unsynced.
      connect(p, b.property_url, type);
      audit(ws, ctx, "gsc.oauth_started", p.name, "security", "notice");
      return json({ authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?state=demo", state_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), property_type: type });
    },
  ],
  [
    "GET",
    /^\/v1\/integrations\/gsc\/([^/]+)$/,
    (ctx, m) => {
      const f = ctx.workspaceId ? findConnection(ctx.workspaceId, m[1]!) : null;
      return f ? json(connectionView(f.p, f.c)) : problem(404, "not_found", "no such Search Console connection");
    },
  ],
  [
    "DELETE",
    /^\/v1\/integrations\/gsc\/([^/]+)$/,
    (ctx, m) => {
      const f = ctx.workspaceId ? findConnection(ctx.workspaceId, m[1]!) : null;
      if (!f) return problem(404, "not_found", "no such Search Console connection");
      disconnect(f.p);
      audit(workspaceOf(ctx)!, ctx, "gsc.disconnected", f.p.name, "security", "notice");
      return new Response(null, { status: 204 });
    },
  ],
  [
    "POST",
    /^\/v1\/integrations\/gsc\/([^/]+)\/sync$/,
    (ctx, m) => {
      const f = ctx.workspaceId ? findConnection(ctx.workspaceId, m[1]!) : null;
      if (!f) return problem(404, "not_found", "no such Search Console connection");
      queueSync(f.c);
      return json({ connection_id: f.c.id, queued: true }, 202);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/gsc$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const c = gscOf(p);
      return json({ connection: c ? connectionView(p, c) : null });
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/gsc\/correlation$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(correlationOf(p, ctx.url.searchParams.get("timeframe") ?? "30d")) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/gsc\/prompt-candidates$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(promptCandidatesOf(p, ctx.url.searchParams.get("timeframe") ?? "30d")) : problem(404, "not_found", "Project not found.");
    },
  ],
  // white-label
  [
    "PUT",
    /^\/v1\/agency\/theme$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      const b = ctx.body as { theme_id?: string; color_primary?: string | null; color_accent?: string | null; color_bg?: string | null; color_fg?: string | null; font_family?: string; hide_nominara_brand?: boolean; name?: string; is_default?: boolean; email_from_name?: string | null; email_reply_to?: string | null; custom_css?: string | null; email_footer_html?: string | null };
      const themes = themesOf(ws);
      const existing = b.theme_id ? themes.find((x) => x.theme_id === b.theme_id) : undefined;
      if (b.theme_id && !existing) return problem(404, "not_found", "Theme not found.");
      // No theme_id creates a theme (the API's contract); a new theme starts on the platform colours with no assets.
      const t = existing ?? { theme_id: `thm_${crypto.randomUUID().slice(0, 8)}`, name: "Untitled theme", is_default: themes.length === 0, color_primary: null, color_accent: null, color_bg: null, color_fg: null, font_family: "Geist", logo_url: null, hide_nominara_brand: false, custom_css: null, email_from_name: null, email_reply_to: null, email_footer_html: null, logo_dark_url: null, favicon_url: null };
      const hex = /^#[0-9a-f]{6}$/i;
      for (const k of ["color_primary", "color_accent", "color_bg", "color_fg"] as const) if (typeof b[k] === "string" && !hex.test(b[k]!)) return problem(400, "validation_failed", `${k} must be a 6-digit hex colour.`);
      const pick = (k: "color_primary" | "color_accent" | "color_bg" | "color_fg") => (b[k] !== undefined ? b[k] : t[k]);
      const ratio = contrast(pick("color_fg") ?? "#0f172a", pick("color_bg") ?? "#ffffff");
      const pRatio = contrast(pick("color_primary") ?? "#0f766e", pick("color_bg") ?? "#ffffff");
      // The API's shape (STORY-097): 400 validation_failed, details name the token, the measured ratio, the threshold and a passing hex.
      if (ratio < 4.5) return problem(400, "validation_failed", `Text on background is ${ratio.toFixed(2)}:1; it needs 4.5:1.`, { issues: [{ path: ["color_fg"], message: "below 4.5:1" }], token: "color_fg_on_bg", measured_ratio: ratio, threshold: 4.5, suggestion: "#0f172a" });
      if (pRatio < 3) return problem(400, "validation_failed", `The primary colour on background is ${pRatio.toFixed(2)}:1; it needs 3:1.`, { issues: [{ path: ["color_primary"], message: "below 3:1" }], token: "color_primary_on_bg", measured_ratio: pRatio, threshold: 3, suggestion: "#0f766e" });
      if (b.hide_nominara_brand && planValue(ws.plan, "whitelabel.remove_branding") !== true) return problem(403, "feature_not_in_plan", "Removing Nominara branding is not in your plan.", { key: "whitelabel.remove_branding", min_plan: "business" });
      if (existing?.is_default && b.is_default === false) return problem(400, "validation_failed", "a workspace always has exactly one default theme; make another theme the default instead", { issues: [{ path: ["is_default"], message: "the default theme cannot be unset directly" }] });
      // The style override and the footer are sanitised here as on the API path: a refused construct rejects the whole save, the rest is dropped and reported.
      const dropped = { custom_css: [] as { construct: string; reason: string; kind: "property" | "value" | "selector" | "at_rule" | "rule" }[], email_footer_html: [] as { construct: string; reason: string }[] };
      let css = t.custom_css;
      if (b.custom_css !== undefined) {
        const r = demoSanitiseCss(b.custom_css);
        if (!r.ok) return problem(400, "validation_failed", "The style override was refused.", { issues: [], refused: r.refused });
        css = r.css;
        dropped.custom_css = r.dropped;
      }
      let footer = t.email_footer_html;
      if (b.email_footer_html !== undefined) {
        const f = demoSanitiseFooter(b.email_footer_html);
        footer = f.html;
        dropped.email_footer_html = f.dropped;
      }
      const { theme_id: _id, is_default: _d, custom_css: _c, email_footer_html: _f, ...rest } = b;
      Object.assign(t, rest, { name: b.name?.trim() || t.name, custom_css: css, email_footer_html: footer });
      if (!existing) themes.push(t);
      if (b.is_default === true || (!existing && themes.length === 1)) for (const x of themes) x.is_default = x === t;
      audit(ws, ctx, "theme.updated", t.name, "workspace");
      return json({ ...t, dropped });
    },
  ],
  [
    "POST",
    /^\/v1\/themes\/([^/]+)\/assets$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const t = themesOf(ws).find((x) => x.theme_id === m[1]);
      if (!t) return problem(404, "not_found", "Theme not found.");
      const b = ctx.body as { slot: "logo_light" | "logo_dark" | "favicon"; content_type: string; data_base64: string };
      if (!["logo_light", "logo_dark", "favicon"].includes(b.slot)) return problem(400, "validation_failed", "Unknown asset slot.", { issues: [{ path: ["slot"], message: "must be logo_light, logo_dark or favicon" }] });
      const bytes = Math.floor((b.data_base64.length * 3) / 4);
      const limit = b.slot === "favicon" ? 100 * 1024 : 256 * 1024;
      if (bytes > limit) return problem(400, "validation_failed", "The upload was refused.", { issues: [], refused: [{ construct: "size", message: `the file is ${bytes} bytes; the limit for ${b.slot} is ${limit} bytes` }] });
      // As the API does: the admin theme names the asset by its platform-origin path, never by bytes. The demo has no object store, so
      // the bytes are kept aside: GET on that path answers them raw, and only the portal overview projection turns the logo into the enveloped data: URL.
      demoAssetData.set(`${ws.id}:${t.theme_id}:${b.slot}`, { type: b.content_type, base64: b.data_base64 });
      if (b.slot === "logo_light") {
        t.logo_url = `/v1/themes/${t.theme_id}/assets/logo_light`;
        demoLogoData.set(`${ws.id}:${t.theme_id}`, `data:${b.content_type};base64,${b.data_base64}`);
      } else if (b.slot === "logo_dark") t.logo_dark_url = `/v1/themes/${t.theme_id}/assets/logo_dark`;
      else t.favicon_url = `/v1/themes/${t.theme_id}/assets/favicon`;
      audit(ws, ctx, "theme.updated", t.name, "workspace");
      return json({ theme_id: t.theme_id, slot: b.slot, url: `/v1/themes/${t.theme_id}/assets/${b.slot}`, content_type: b.content_type, width: 1, height: 1, bytes }, 201);
    },
  ],
  [
    "GET",
    /^\/v1\/themes\/([^/]+)\/assets\/(logo_light|logo_dark|favicon)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const stored = themesOf(ws).some((x) => x.theme_id === m[1]) ? demoAssetData.get(`${ws.id}:${m[1]}:${m[2]}`) : undefined;
      if (!stored) return problem(404, "not_found", "No such asset.");
      return new Response(Buffer.from(stored.base64, "base64"), { status: 200, headers: { "content-type": stored.type, "cache-control": "private, no-store" } });
    },
  ],
  [
    "GET",
    /^\/v1\/agency\/domains$/,
    (ctx) => json(((workspaceOf(ctx) as Ext).domains ??= [])),
  ],
  [
    "POST",
    /^\/v1\/agency\/domains$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as Ext;
      if (planValue(ws.plan, "whitelabel.custom_domain") !== true) return problem(403, "feature_not_in_plan", "Custom domains are not in your plan.", { key: "whitelabel.custom_domain", min_plan: "business" });
      const host = (ctx.body as { hostname?: string }).hostname?.trim().toLowerCase() ?? "";
      if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) return problem(400, "validation_failed", "Enter a hostname like insights.agency.com.");
      if ([...state().workspaces.values()].some((w) => (w as Ext).domains?.some((d) => d.hostname === host))) return problem(409, "conflict", "That hostname is already in use.");
      const token = (hash(host) >>> 0).toString(16).padStart(8, "0").repeat(4);
      const d: CustomDomain = { id: crypto.randomUUID(), hostname: host, status: "pending", cert_status: "pending", records: [{ type: "CNAME", name: host, value: "portal-edge.nominara.com" }, { type: "TXT", name: `_nominara.${host}`, value: `nominara-verify-${token}` }], dns_verified_at: null };
      (ws.domains ??= []).unshift(d);
      audit(ws, ctx, "custom_domain.added", host, "security", "notice");
      return json(d, 201);
    },
  ],
  [
    "POST",
    /^\/v1\/agency\/domains\/([^/]+)\/verify$/,
    (ctx, m) => {
      const d = ((workspaceOf(ctx) as Ext).domains ?? []).find((x) => x.id === m[1]);
      if (!d) return problem(404, "not_found", "Domain not found.");
      // DEMO: both records resolve on the first check.
      d.dns_verified_at = new Date().toISOString();
      d.cert_status = "issued";
      d.status = "active";
      return json(d);
    },
  ],
  [
    "DELETE",
    /^\/v1\/agency\/domains\/([^/]+)$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as Ext;
      const i = (ws.domains ?? []).findIndex((x) => x.id === m[1]);
      if (i < 0) return problem(404, "not_found", "Domain not found.");
      audit(ws, ctx, "custom_domain.removed", ws.domains![i]!.hostname, "security", "notice");
      ws.domains!.splice(i, 1);
      return new Response(null, { status: 204 });
    },
  ],
];

/** WCAG relative-luminance contrast ratio. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
