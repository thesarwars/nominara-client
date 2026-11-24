/**
 * DEMO ONLY — an in-memory implementation of the documented nominara-api endpoints the screens
 * use, served through the SAME typed client (lib/api/transport.ts passes it as `fetch`). Envelopes,
 * error taxonomy, wallet headers, idempotent price confirmation and realtime events all follow
 * api-specification.md, so switching NEXT_PUBLIC_NOMINARA_DATA to "api" changes no screen code.
 */
import type { CreateProjectBody, CreateProjectResult, CreateWorkspaceBody, Discovery, Entitlements, ProjectList, Run, RunEstimate, Wallet, Workspace, WorkspaceList } from "@/lib/api/contract";
import type { Topics } from "@/lib/api/contract";
import type { AccessGrant } from "@/lib/api/contract";
import type { RenderingQuality } from "@/lib/api/contract";
import type { Fingerprint } from "@/lib/api/contract";
import type { Me, Persona, WorkspaceSummaryWire } from "@/lib/api/contract";
import { slugify } from "@/lib/format";
import { customRangeDays, isDay } from "@/lib/filters/custom-range";
import { ESCALATION, requiresConfirmation } from "@/lib/credits/escalation";
import { GROWTH_MAP_GRANULARITY, growthMap, scorecards, summaryRow, topicWire } from "./data";
import { tasksOf, toActionItem } from "./tasks";
import { CONFIRMABLE_FIELDS } from "@/lib/api/discovery-fields";
import { isReservedWorkspaceSlug } from "@/lib/api/reserved-slugs";

import { CREDIT_PACKS, PLAN_ENGINES, planValue, resolveEntitlements, TIERS, type Tier } from "./plans";
import { hash, rng, round1 } from "./random";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "./seed";
import { DEMO_SOURCE_HEADER } from "@/lib/api/demo-served";
import { findingsOf } from "./aux";
import { DEMO_CATEGORIES } from "./categories";
import { sectionRoutes } from "./routes";
import { autoTopupOf } from "./routes/settings";
import { available, emit, state, type DemoProject, type DemoRun, type DemoWorkspace } from "./state";

import { APP_URL, debit, filters, json, ledger, problem, projectOf, SESSION, sessionCookie, settleDuePurchases, signIn, startPlanChange, topicsRefusal, userByEmail, walletHeaders, workspaceOf, type Ctx, type Route } from "./http";

/**
 * The discovery payload for a project: GET and the confirm response share it, minus the fields already confirmed. Like the API (STORY-195 AC6), a field
 * is written the moment it is found, so a read DURING the pass shows what exists so far: the brand name early, the category later, then `completed`.
 */
const DISCOVERY_MS = 8000;
const BRAND_AT = 0.3;
const CATEGORY_AT = 0.65;
function discoveryOf(p: NonNullable<ReturnType<typeof projectOf>>): Discovery {
  const elapsed = Date.now() - (p.discoveryDoneAt - DISCOVERY_MS);
  const done = elapsed >= DISCOVERY_MS;
  if (done && p.discoveryStatus === "running") p.discoveryStatus = "completed";
  const edited = (k: string) => (p.editedFields?.includes(k) ? { user_edited: true as const } : {});
  const fields: Discovery["fields"] = {};
  if (elapsed >= DISCOVERY_MS * BRAND_AT) fields.brand_name = { value: p.name, confidence: 0.94, source: "Organization schema", ...edited("brand_name") };
  // An accept keeps the machine's confidence and source (`user_edited` stays false); an override, or a category supplied at creation, is the operator's own (confidence 1).
  const accepted = !!p.categorySlug && !p.editedFields?.includes("category") && !!p.confirmedFields?.includes("category");
  if (elapsed >= DISCOVERY_MS * CATEGORY_AT) fields.category = accepted ? { value: p.categorySlug!, confidence: 0.52, source: "text classification" } : p.categorySlug ? { value: p.categorySlug, confidence: 1, source: "operator", ...edited("category") } : { value: "b2b_software", confidence: 0.52, source: "text classification" };
  return {
    discovery_status: p.discoveryStatus,
    duration_ms: done ? 7800 : null,
    fields,
    competitors_proposed: done ? [{ name: "Comparison-page rival", confidence: 0.55, basis: "own comparison page", basis_url: `https://${p.rootDomain}/compare` }, { name: "Category peer", confidence: 0.7, basis: "category peers" }] : [],
    prompts_generated: [],
    prompts_free_remaining: 0,
    credits_charged: 0,
    low_confidence_fields: fields.category && !p.categorySlug ? ["category"].filter((k) => !p.confirmedFields?.includes(k)) : [],
  };
}


// ---------------------------------------------------------------- runs ---

let ticker: ReturnType<typeof setInterval> | null = null;
const ceremonies = new Map<string, string | null>();

function runPublic(r: DemoRun): Run {
  return r.run;
}

function startTicker() {
  if (ticker) return;
  ticker = setInterval(tick, 750);
}

function tick() {
  const s = state();
  const now = Date.now();
  let active = 0;
  for (const r of s.runs.values()) {
    if (r.settled) continue;
    active++;
    const run = r.run;
    if (now < r.startsAt) continue;
    const pct = Math.min(100, Math.round(((now - r.startsAt) / r.durationMs) * 100));
    run.status = "running";
    run.started_at ??= new Date(r.startsAt).toISOString();
    run.pct = pct;
    run.captured = Math.round((run.planned * pct) / 100);
    run.eta_ms = Math.max(0, r.startsAt + r.durationMs - now);
    emit(r.workspaceId, "run.progress", {
      run_id: run.run_id,
      project_id: run.project_id,
      planned: run.planned,
      captured: run.captured,
      skipped: 0,
      failed: 0,
      pct,
      eta_ms: run.eta_ms,
    });
    if (pct >= 100) (r.degrade ? failCompletely : complete)(r);
  }
  if (!active && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

/** A run whose every engine was degraded: `failed`, nothing captured, nothing charged (STORY-195 AC4's first run). */
function failCompletely(r: DemoRun) {
  const run = r.run;
  r.settled = true;
  run.status = "failed";
  run.captured = 0;
  run.pct = 0;
  run.finished_at = new Date().toISOString();
  run.eta_ms = null;
  emit(r.workspaceId, "run.failed", { run_id: run.run_id, project_id: run.project_id, error_code: "engine_unavailable", failed_engines: run.engine_keys });
}

function complete(r: DemoRun) {
  const s = state();
  const run = r.run;
  const p = s.projects.get(run.project_id);
  r.settled = true;
  run.status = "completed";
  run.finished_at = new Date().toISOString();
  run.eta_ms = 0;
  const w = s.wallets.get(r.workspaceId);
  if (w && r.reservation > 0) {
    w.reserved -= r.reservation;
    debit(r.workspaceId, r.reservation, "manual_scan", run.project_id, "run");
    run.charge = { credits: r.reservation, charged: true, reason: "manual_deep_scan" };
    emit(r.workspaceId, "credits.debited", { action_code: "manual_scan", credits: r.reservation, available_after: available(w), reference_type: "run", reference_id: run.run_id, project_id: run.project_id });
  }
  if (p) {
    p.lastRunAt = Date.now();
    if (!p.profile) {
      p.profile = firstProfile(p, run.planned);
      p.status = "active";
      emit(r.workspaceId, "task.created", { task_id: `tsk-${p.slug}-first`, project_id: p.id, status: "todo", title: "Allow GPTBot in robots.txt", priority: "high", impact_score: 78, rule_code: "AUX-R-002" });
    }
  }
  emit(r.workspaceId, "run.completed", { run_id: run.run_id, project_id: run.project_id, status: "completed", captured: run.captured, failed: 0, duration_ms: r.durationMs, visibility_delta: null });
}

/** The first measured state of a new project: real-looking, no deltas (there is no prior window). */
function firstProfile(p: DemoProject, n: number): NonNullable<DemoProject["profile"]> {
  const r = rng(p.seed);
  const engines: Record<string, { score: number; delta: null }> = {};
  for (const e of ["perplexity", "google_aio", "chatgpt", "google_ai_mode", "gemini", "claude"]) engines[e] = { score: round1(38 + r() * 30), delta: null };
  return {
    n,
    blendedDelta: null,
    engines,
    presence: 0.42 + r() * 0.25,
    presenceDelta: null,
    sov: 0.12 + r() * 0.15,
    sovDelta: null,
    sentiment: round1(55 + r() * 25),
    sentimentDelta: null,
    citations: Math.round(n * 0.9),
    owned: Math.round(n * 0.12),
    citationShare: 0.08 + r() * 0.1,
    citationShareDelta: null,
    rendering: round1(25 + r() * 30),
    renderingDelta: null,
    startScore: 50,
    levers: [],
    tasks: { critical: 0, high: 1, medium: 1, low: 0 },
    attributes: { price: false, rating: r() > 0.5, image: true, description: true, link: true },
  };
}

function newRun(p: DemoProject, trigger: Run["trigger"], reservation: number, delayMs: number, durationMs: number, extra: Pick<DemoRun, "degrade" | "retryOf"> = {}): DemoRun {
  const s = state();
  const ws = s.workspaces.get(p.workspaceId)!;
  const engines = PLAN_ENGINES[ws.plan];
  const planned = p.promptsActive * engines.length;
  const cached = trigger === "manual" ? Math.round(planned * 0.2) : 0;
  const now = Date.now();
  const r: DemoRun = {
    workspaceId: p.workspaceId,
    queuedAt: now,
    startsAt: now + delayMs,
    durationMs,
    reservation,
    settled: false,
    ...extra,
    run: {
      run_id: crypto.randomUUID(),
      project_id: p.id,
      trigger,
      status: "queued",
      engine_keys: engines,
      planned,
      captured: 0,
      skipped: 0,
      failed: 0,
      pct: 0,
      eta_ms: delayMs + durationMs,
      started_at: null,
      finished_at: null,
      charge: null,
      forecast: { planned_cells: planned, live_cells: planned - cached, cached_cells: cached, cached_by_layer: { l1: cached, l2: 0 } },
    },
  };
  s.runs.set(r.run.run_id, r);
  startTicker();
  return r;
}

function estimate(ws: DemoWorkspace, p: DemoProject): RunEstimate {
  const w = state().wallets.get(ws.id)!;
  const price = Number(planValue(ws.plan, "deep_scan.credits") ?? 0);
  const avail = available(w);
  const engines = PLAN_ENGINES[ws.plan];
  const planned = p.promptsActive * engines.length;
  const cached = Math.round(planned * 0.2);
  const reasons: RunEstimate["confirmation"]["reasons"] = [];
  if (price > 25) reasons.push("credits_above_threshold");
  if (price > avail * 0.1) reasons.push("large_share_of_balance");
  if (avail - price < 50) reasons.push("balance_after_below_floor");
  return {
    credits: price,
    forecast: { planned_cells: planned, live_cells: planned - cached, cached_cells: cached, cached_by_layer: { l1: cached, l2: 0 } },
    prompt_count: p.promptsActive,
    engine_keys: engines,
    capturable: planned > 0,
    credits_charged: 0,
    wallet: { available: avail, after: avail - price, shortfall: avail < price ? price - avail : null, cycle_end: w.cycleEnd },
    scans_affordable: price > 0 ? Math.floor(avail / price) : 0,
    confirmation: { required: requiresConfirmation({ debit: price, available: avail, zeroProjectTier: false }), reasons },
  };
}

// -------------------------------------------------------------- routes ---

const coreRoutes: Route[] = [
  // identity
  ["POST", /^\/v1\/auth\/otp\/request$/, () => json({ status: "sent", expires_in_ms: 600000 }, 201), { auth: false }],
  [
    "POST",
    /^\/v1\/auth\/otp\/verify$/,
    (ctx) => {
      const b = ctx.body as { email?: string; code?: string };
      if (!b.email || !/^\d{8}$/.test(b.code ?? "")) return problem(400, "validation_failed", "Enter the 8-digit code from the email.", { issues: [{ path: ["code"], message: "must be exactly 8 digits" }] });
      const sid = signIn(userByEmail(b.email, true)!, ctx.req.headers.get("user-agent"));
      return json(null, 200, { "set-cookie": sessionCookie(sid) });
    },
    { auth: false },
  ],
  [
    "POST",
    /^\/v1\/auth\/passkey\/options$/,
    (ctx) => {
      const b = ctx.body as { purpose?: string; email?: string };
      const id = crypto.randomUUID();
      ceremonies.set(id, b.purpose === "registration" && b.email ? b.email : null);
      return json({ ceremony_id: id, options: { challenge: "ZGVtbw", rpId: "localhost" } }, 201);
    },
    { auth: false },
  ],
  [
    "POST",
    /^\/v1\/auth\/passkey\/verify$/,
    (ctx) => {
      const email = ceremonies.get((ctx.body as { ceremony_id?: string }).ceremony_id ?? "") ?? null;
      const sid = signIn(email ? userByEmail(email, true)! : userByEmail(DEMO_EMAIL, false)!, ctx.req.headers.get("user-agent"));
      return json({ outcome: "signed_in" }, 200, { "set-cookie": sessionCookie(sid) });
    },
    { auth: false },
  ],
  [
    "POST",
    /^\/v1\/auth\/oauth\/(google|github|microsoft)\/start$/,
    (ctx, m) => {
      const intent = ctx.url.searchParams.get("intent") === "sign_up" ? "sign_up" : "sign_in";
      return json({ authorization_url: `${APP_URL}/onboarding/auth/callback?provider=${m[1]}&state=demo-${intent}&code=demo`, state_expires_at: new Date(Date.now() + 600000).toISOString() }, 201);
    },
    { auth: false },
  ],
  [
    "GET",
    /^\/v1\/auth\/oauth\/(google|github|microsoft)\/callback$/,
    (ctx, m) => {
      const signUp = ctx.url.searchParams.get("state") === "demo-sign_up";
      const userId = signUp ? userByEmail(`new.${m[1]}.${Date.now().toString(36)}@example.com`, true)! : userByEmail(DEMO_EMAIL, false)!;
      return json({ outcome: "signed_in", user_status: "active" }, 200, { "set-cookie": sessionCookie(signIn(userId, ctx.req.headers.get("user-agent"))) });
    },
    { auth: false },
  ],
  ["POST", /^\/v1\/auth\/sso\/([^/]+)\/start$/, () => problem(404, "not_found", "No SSO connection exists for that workspace."), { auth: false }],
  [
    "POST",
    /^\/v1\/auth\/logout$/,
    (ctx) => {
      if (ctx.sid) state().sessions.delete(ctx.sid);
      return json(null, 200, { "set-cookie": sessionCookie(null) });
    },
    { auth: false },
  ],
  [
    "GET",
    /^\/v1\/me$/,
    (ctx) => {
      const u = state().users.get(ctx.userId!)!;
      const me: Me = {
        user: { user_id: u.id, name: u.name, email: u.email },
        persona: u.persona,
        locale: "en-US",
        timezone: workspaceOf(ctx)?.timezone ?? "UTC",
        active_workspace_id: ctx.workspaceId,
      };
      return json(me);
    },
  ],
  [
    "PATCH",
    /^\/v1\/me$/,
    (ctx) => {
      const u = state().users.get(ctx.userId!)!;
      u.persona = (ctx.body as { persona: Persona }).persona;
      const me: Me = { user: { user_id: u.id, name: u.name, email: u.email }, active_workspace_id: ctx.workspaceId, persona: u.persona, locale: "en-US", timezone: "UTC" };
      return json(me);
    },
  ],
  [
    "GET",
    /^\/v1\/workspaces$/,
    (ctx) =>
      json(
        [...state().workspaces.values()]
          .filter((w) => w.members.some((m) => m.userId === ctx.userId))
          .map((w) => {
            const role = w.members.find((m) => m.userId === ctx.userId)!.role;
            return { workspace_id: w.id, name: w.name, slug: w.slug, role, plan_key: w.plan, status: "active" as const, relationship: role === "owner" ? ("owned" as const) : ("joined" as const) };
          }) satisfies WorkspaceList,
      ),
  ],
  [
    "POST",
    /^\/v1\/workspaces$/,
    (ctx) => {
      const s = state();
      const b = ctx.body as CreateWorkspaceBody;
      const owned = [...s.workspaces.values()].find((w) => w.members.some((m) => m.userId === ctx.userId && m.role === "owner"));
      if (owned) return problem(409, "workspace_limit_reached", "You already own a workspace.", { owned_workspace_id: owned.id, owned_workspace_name: owned.name });
      // STORY-195 AC2: a supplied slug is validated and never silently altered; absent, it is derived from the name and skips the reserved words.
      if (b.slug !== undefined && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(b.slug)) return problem(400, "validation_failed", "Use lowercase letters, digits and single hyphens.", { issues: [{ path: ["slug"], message: "lowercase letters, digits and single hyphens only" }] });
      if (b.slug !== undefined && isReservedWorkspaceSlug(b.slug)) return problem(409, "conflict", "this workspace address is kept by the product", { reason: "slug_reserved" });
      if (b.slug !== undefined && [...s.workspaces.values()].some((w) => w.slug === b.slug)) return problem(409, "conflict", "this workspace address is already taken", { reason: "slug_taken" });
      let derived = slugify(b.name) || "workspace";
      if (isReservedWorkspaceSlug(derived)) derived = `${derived}-${crypto.randomUUID().slice(0, 6)}`;
      const id = crypto.randomUUID();
      const now = Date.now();
      const ws: DemoWorkspace = {
        id,
        name: b.name,
        slug: b.slug ?? derived,
        orgType: b.org_type ?? "in_house",
        region: b.region ?? "us-east-1",
        timezone: b.timezone ?? "UTC",
        plan: "free",
        createdAt: now,
        members: [{ userId: ctx.userId!, role: "owner" }],
        invitations: [],
      };
      s.workspaces.set(id, ws);
      const d = new Date(now);
      s.wallets.set(id, { included: Number(planValue("free", "credits.included_per_cycle")), purchased: 0, reserved: 0, cycleEnd: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10) });
      s.toolRuns.set(id, []);
      const iso = new Date(now).toISOString();
      return json(
        { id, name: ws.name, slug: ws.slug, org_type: ws.orgType, region: ws.region, timezone: ws.timezone, plan_key: ws.plan, entitlement_version: 1, status: "trialing", created_at: iso, updated_at: iso } satisfies Workspace,
        201,
      );
    },
  ],
  [
    "POST",
    /^\/v1\/workspaces\/([^/]+)\/switch$/,
    (ctx, m) => {
      const ws = state().workspaces.get(m[1]!);
      if (!ws || !ws.members.some((x) => x.userId === ctx.userId)) return problem(403, "workspace_mismatch", "You are not a member of that workspace.");
      state().sessions.get(ctx.sid!)!.workspaceId = ws.id;
      return json(null, 200, { "set-cookie": sessionCookie(ctx.sid) });
    },
  ],
  [
    "POST",
    /^\/v1\/workspaces\/([^/]+)\/invitations$/,
    (ctx, m) => {
      const ws = state().workspaces.get(m[1]!);
      if (!ws || ws.id !== ctx.workspaceId) return problem(404, "not_found", "Workspace not found.");
      const b = ctx.body as { email: string; role: string };
      const seats = planValue(ws.plan, "seats.max");
      if (typeof seats === "number" && ws.members.length + ws.invitations.length >= seats)
        return problem(403, "entitlement_exceeded", `Your plan includes ${seats} seat${seats === 1 ? "" : "s"}.`, { key: "seats.max", limit: seats, current: ws.members.length + ws.invitations.length });
      const inv = { id: crypto.randomUUID(), email: b.email, role: b.role, status: "pending" as const };
      ws.invitations.push(inv);
      return json({ invitation_id: inv.id, email: inv.email, role: inv.role, status: inv.status }, 201);
    },
  ],
  [
    "GET",
    /^\/v1\/workspaces\/([^/]+)\/summary$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx);
      if (!ws || ws.id !== m[1]) return problem(404, "not_found", "Workspace not found.");
      const projects = [...state().projects.values()].filter((p) => p.workspaceId === ws.id);
      const projectsLimit = planValue(ws.plan, "projects.max");
      const promptsLimit = planValue(ws.plan, "prompts.max_total");
      const body: WorkspaceSummaryWire = {
        workspace_id: ws.id,
        plan_key: ws.plan,
        window_days: 30,
        projects: projects.map((p) => summaryRow(p, ws.plan, ws.timezone)),
        // Everything the demo backend serves is fabricated, so every engine is `demo`.
        engines: PLAN_ENGINES[ws.plan].map((engine_key) => ({ engine_key, data_source: "demo" as const })),
        health: {
          projects_used: projects.length,
          projects_limit: typeof projectsLimit === "number" ? projectsLimit : null,
          prompts_used: projects.reduce((a, p) => a + p.promptsActive, 0),
          prompts_limit: typeof promptsLimit === "number" ? promptsLimit : null,
          credits: null,
        },
      };
      return json(body);
    },
  ],
  [
    "GET",
    /^\/v1\/workspaces\/([^/]+)\/action-items$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx);
      if (!ws || ws.id !== m[1]) return problem(404, "not_found", "Workspace not found.");
      // FR-GD-02 order: impact, then severity, then age (oldest first). Cursor = opaque base64 offset.
      const SEV = ["critical", "high", "medium", "low"];
      const rank = (v: string | null) => (v === null ? SEV.length : SEV.indexOf(v));
      const items = [...state().projects.values()]
        .filter((p) => p.workspaceId === ws.id)
        .flatMap((p) => tasksOf(p).filter((t) => t.status === "todo" || t.status === "in_progress" || t.status === "in_review").map((t) => toActionItem(p, t, ws.plan)));
      items.sort((a, b) => (b.impact ?? 0) - (a.impact ?? 0) || rank(a.severity) - rank(b.severity) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      const limit = Math.min(200, Math.max(1, Number(ctx.url.searchParams.get("limit") ?? 50) || 50));
      const cursor = ctx.url.searchParams.get("cursor");
      const start = cursor ? Number(Buffer.from(cursor, "base64").toString()) : 0;
      if (!Number.isInteger(start) || start < 0) return problem(400, "validation_failed", "Invalid cursor.");
      const end = start + limit;
      return json(items.slice(start, end), 200, {}, { cursor_next: end < items.length ? Buffer.from(String(end)).toString("base64") : null, has_more: end < items.length, limit });
    },
  ],
  // billing
  [
    "GET",
    /^\/v1\/billing\/entitlements$/,
    (ctx) => {
      const ws = workspaceOf(ctx);
      if (!ws) return problem(403, "forbidden", "Choose a workspace first.");
      // effective(key) = plan value + Σ add-on contributions (plans-and-entitlements §8).
      const e = resolveEntitlements(ws.plan);
      const addons = (ws as { addons?: { key: string; quantity: number }[] }).addons ?? [];
      const qty = (k: string) => addons.find((a) => a.key === k)?.quantity ?? 0;
      const bump = (key: keyof typeof e, by: number) => {
        const row = e[key] as { value: unknown; source: string };
        if (by > 0 && typeof row.value === "number") Object.assign(row, { value: row.value + by, source: "addon" });
      };
      const perProject = Number(planValue(ws.plan, "prompts.max_per_project") ?? 0);
      bump("projects.max", qty("extra_project"));
      bump("prompts.max_total", qty("extra_project") * perProject);
      bump("seats.max", qty("extra_seat"));
      const version = TIERS.indexOf(ws.plan) + 1 + addons.reduce((a, x) => a + x.quantity, 0) * 10;
      return json({ workspace_id: ws.id, plan_key: ws.plan, entitlement_version: version, entitlements: e } satisfies Entitlements);
    },
  ],
  [
    "GET",
    /^\/v1\/billing\/wallet$/,
    (ctx) => {
      if (ctx.workspaceId) settleDuePurchases(ctx.workspaceId);
      const w = ctx.workspaceId ? state().wallets.get(ctx.workspaceId) : null;
      if (!w) return problem(403, "forbidden", "Choose a workspace first.");
      const cap = planValue(workspaceOf(ctx)!.plan, "credits.lookups_per_day_max");
      const t = new Date();
      const wallet = {
        available: available(w),
        included_balance: w.included,
        purchased_balance: w.purchased,
        reserved: w.reserved,
        expiring_soon: w.included > 0 ? { credits: w.included, expires_at: w.cycleEnd } : null,
        cycle_end: w.cycleEnd,
        lifetime_granted: w.included,
        lifetime_purchased: w.purchased,
        lifetime_spent: 0,
        // The wallet carries the auto-top-up configuration (API NEW-D-6); PUT /billing/wallet/auto-topup changes it.
        auto_topup: autoTopupOf(workspaceOf(ctx)!),
      } satisfies Wallet;
      // STORY-095 AC12: the shared daily counter for capture-backed tools, in the served shape (`cap` null where the plan sets none, never 0).
      const daily_lookups = { used: state().dailyLookups.get(`${ctx.workspaceId}|${t.toISOString().slice(0, 10)}`) ?? 0, cap: typeof cap === "number" ? cap : null };
      const daily_resets_at = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1)).toISOString();
      return json({ ...wallet, daily_lookups, daily_resets_at });
    },
  ],
  [
    "POST",
    /^\/v1\/billing\/checkout-session$/,
    (ctx) => {
      const ws = workspaceOf(ctx);
      const plan = (ctx.body as { plan_key: Tier }).plan_key;
      if (!ws || !TIERS.includes(plan)) return problem(400, "validation_failed", "Unknown plan.");
      // The plan changes when the (simulated) webhook lands, not here (STORY-075a): the return page waits for entitlement_version.
      startPlanChange(ws.id, plan);
      // Like the API, the answer is the hosted page, and Checkout returns to Plan & Add-ons (?checkout=success), where the
      // page waits for entitlement_version to change. The demo's page is that return URL itself.
      const checkout_url = "/settings/plan?checkout=success";
      return json({ checkout_url, session_id: `cs_demo_${crypto.randomUUID()}` }, 201);
    },
  ],
  // projects
  [
    "GET",
    /^\/v1\/projects$/,
    (ctx) => {
      const ws = workspaceOf(ctx);
      if (!ws) return json([]);
      return json(
        [...state().projects.values()]
          .filter((p) => p.workspaceId === ws.id)
          .map((p) => {
            const { engine_scores, ...rest } = summaryRow(p, ws.plan, ws.timezone);
            return { ...rest, engine_scores: engine_scores?.map(({ data_source: _source, ...e }) => e) ?? null };
          }) satisfies ProjectList,
      );
    },
  ],
  [
    "POST",
    /^\/v1\/projects$/,
    (ctx) => {
      const s = state();
      const ws = workspaceOf(ctx);
      if (!ws) return problem(403, "forbidden", "Choose a workspace first.");
      const b = ctx.body as CreateProjectBody;
      let host: string;
      try {
        const u = new URL(b.root_url);
        if (!/^https?:$/.test(u.protocol)) return problem(422, "unsafe_target", "That URL can't be fetched.", { reason: "unsupported_scheme" });
        if (/^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname)) return problem(422, "unsafe_target", "That URL can't be fetched.", { reason: "internal_address" });
        host = u.hostname.replace(/^www\./, "");
      } catch {
        return problem(400, "validation_failed", "Enter a full URL, like https://example.com.", { issues: [{ path: ["root_url"], message: "Invalid url" }] });
      }
      // STORY-189 AC2: a category outside the taxonomy is a 422 naming the field.
      if (b.category_slug !== undefined && !DEMO_CATEGORIES.some((c) => c.slug === b.category_slug)) return problem(422, "validation_failed", "category is not one of the business categories", { issues: [{ path: ["category_slug"], message: "unknown business category" }] });
      const max = planValue(ws.plan, "projects.max");
      const current = [...s.projects.values()].filter((p) => p.workspaceId === ws.id).length;
      if (typeof max === "number" && current >= max)
        return problem(403, "entitlement_exceeded", `Your plan includes ${max} project${max === 1 ? "" : "s"}.`, { key: "projects.max", limit: max, current }, { kind: "upgrade_plan" });
      const id = crypto.randomUUID();
      const now = Date.now();
      const name = b.name ?? host.split(".")[0]!.replace(/^\w/, (c) => c.toUpperCase());
      let slug = slugify(name) || "project";
      while ([...s.projects.values()].some((p) => p.workspaceId === ws.id && p.slug === slug)) slug = `${slug}-2`;
      const p: DemoProject = {
        id,
        workspaceId: ws.id,
        slug,
        name,
        rootUrl: b.root_url,
        rootDomain: host,
        status: "initializing",
        discoveryStatus: "running",
        categorySlug: b.category_slug ?? null,
        discoveryDoneAt: now + 8000,
        promptsActive: Number(planValue(ws.plan, "prompts.free_at_creation") ?? 10),
        promptsCap: Number(planValue(ws.plan, "prompts.max_per_project") ?? 0),
        promptsGenerated: Number(planValue(ws.plan, "prompts.free_at_creation") ?? 10),
        createdAt: now,
        competitors: (b.competitors ?? []).map((c, i) => ({ name: c.name, base: 50 + i * 6, drift: 0.01 })),
        verticals: b.verticals ?? [],
        topics: [],
        profile: null,
        lastRunAt: null,
        seed: hash(id),
      };
      s.projects.set(id, p);
      // The first results run: included, 0 credits, starts once discovery has proposed prompts.
      // A `degraded.` domain (the free-retry fixture) fails sooner than a healthy first run completes, so a journey does not wait out a whole scan to see it.
      const degrade = host.startsWith("degraded.");
      newRun(p, "scheduled", 0, 8000, degrade ? 4000 : 36000, degrade ? { degrade: true } : {});
      const supplied = (Object.keys(b) as (keyof CreateProjectBody)[]).filter((k) => k !== "root_url");
      return json(
        { project_id: id, root_url: b.root_url, root_domain: host, status: "initializing", discovery_status: "running", prompts_cap: p.promptsCap, fields_supplied: supplied as CreateProjectResult["fields_supplied"], poll: { discovery: `/v1/projects/${id}/discovery`, expected_ms: 8000 } } satisfies CreateProjectResult,
        202,
      );
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/discovery$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      return json(discoveryOf(p));
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/discovery\/confirm$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      // STORY-044 AC5, as the API: confirmed competitors become tracked rows up to the cap, counted after this confirmation; one already tracked is a no-op.
      const confirmed = (ctx.body as { competitors?: { name?: string }[] }).competitors ?? [];
      if (confirmed.length > 0) {
        const have = new Set(p.competitors.map((c) => c.name.toLowerCase()));
        const fresh = [...new Map(confirmed.map((c) => String(c.name ?? "").trim()).filter(Boolean).filter((n) => !have.has(n.toLowerCase())).map((n) => [n.toLowerCase(), n])).values()];
        const cap = Number(planValue(workspaceOf(ctx)!.plan, "competitors.max_per_project") ?? 0);
        if (have.size + fresh.length > cap) return problem(403, "entitlement_exceeded", `This project already tracks ${have.size} of ${cap} competitors.`, { key: "competitors.max_per_project", limit: cap, current: have.size });
        for (const n of fresh) p.competitors.push({ name: n, base: 55, drift: 0.01 });
      }
      const decisions = (ctx.body as { fields?: Record<string, { decision?: string; value?: unknown }> }).fields ?? {};
      const names = Object.keys(decisions);
      // The real contract (confirm-discovery-request.schema.ts) accepts only these keys.
      const bad = names.filter((k) => !CONFIRMABLE_FIELDS.includes(k));
      if (bad.length > 0) return problem(400, "validation_failed", "Enter a field that can be confirmed.", { issues: bad.map((k) => ({ path: ["fields", k], message: "not a confirmable field" })) });
      // Only a field this project's discovery actually produced can be confirmed: a confirmable name with nothing discovered under it has no value to accept.
      const discovered = Object.keys(discoveryOf(p).fields);
      const missing = names.filter((k) => decisions[k]?.decision !== "override" && !discovered.includes(k));
      if (missing.length > 0) return problem(400, "validation_failed", "Confirm a field that was discovered.", { issues: missing.map((k) => ({ path: ["fields", k], message: "not discovered for this project" })) });
      // An override carries the operator's own value; a category outside the taxonomy is a 422 naming the field (STORY-189 AC2), and refuses the whole confirmation.
      const override = decisions.category?.decision === "override" ? decisions.category.value : undefined;
      if (override !== undefined && !DEMO_CATEGORIES.some((c) => c.slug === override)) return problem(422, "validation_failed", "category is not one of the business categories", { issues: [{ path: ["fields", "category", "value"], message: "unknown business category" }] });
      if (override !== undefined) {
        p.categorySlug = override as string;
        p.editedFields = [...new Set([...(p.editedFields ?? []), "category"])];
      }
      else if (names.includes("category")) p.categorySlug = String(discoveryOf(p).fields.category?.value ?? "") || p.categorySlug;
      p.confirmedFields = [...new Set([...(p.confirmedFields ?? []), ...names])];
      return json(discoveryOf(p));
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/fingerprint$/,
    (ctx) => {
      const url = String((ctx.body as { root_url?: string }).root_url ?? "");
      const base: Fingerprint = { root_url: url, status: "complete", reason: null, category: null, verticals: [], platform: null, not_derived: ["verticals"], duration_ms: 900, credits_charged: 0 };
      // A host that names its own outcome keeps the demo able to show every state; anything else gets a stable pseudo-random reading.
      if (/unreachable/i.test(url)) return json({ ...base, status: "unavailable", reason: "unreachable", not_derived: ["category", "verticals"] } satisfies Fingerprint);
      if (/nothing/i.test(url)) return json(base);
      const r = rng(hash(url));
      const cats = ["crm", "payments", "help_desk", "analytics", "ecommerce_platform"];
      const platforms = ["wordpress", "shopify", "webflow"] as const;
      return json({ ...base, category: { value: cats[Math.floor(r() * cats.length)]!, confidence: 0.82 }, platform: r() > 0.5 ? { value: platforms[Math.floor(r() * platforms.length)]!, confidence: 0.9 } : null } satisfies Fingerprint);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/topics$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const ws = workspaceOf(ctx)!;
      return json({
        topics: p.topics.map((t) => {
          const sc = scorecards(p, ws.plan, { timeframe: "30d", engines: [], topics: [t.topic_id] }, ws.timezone);
          return topicWire(p, t, sc.blended.visibility_score);
        }),
      } satisfies Topics);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/rendering-quality$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const ws = workspaceOf(ctx)!;
      const attrs = p.profile?.attributes ?? {};
      const tf = ctx.url.searchParams.get("timeframe");
      const timeframe = tf === "7d" || tf === "90d" ? tf : "30d";
      const days = { "7d": 7, "30d": 30, "90d": 90 }[timeframe];
      const to = new Date();
      const rich = ["google_ai_mode"];
      // Demo coverage: price and rating are all-or-nothing from the profile; the rest is not measured (null, never 0).
      const WEIGHT = { price: 0.25, rating: 0.2, image: 0.15, spec: 0.15, description: 0.1, link: 0.1, availability: 0.05 } as const;
      const attributesFor = (priced: boolean): RenderingQuality["blended"]["attributes"] =>
        (Object.keys(WEIGHT) as (keyof typeof WEIGHT)[]).map((attribute) => {
          const measured = priced && (attribute === "price" || attribute === "rating");
          const f = measured && !attrs[attribute] ? findingsOf(p).find((x) => x.rendering === attribute && x.status !== "resolved" && x.status !== "wont_fix") : undefined;
          return {
            attribute,
            weight: WEIGHT[attribute],
            coverage: measured ? (attrs[attribute] ? 1 : 0) : null,
            surface_unavailable: !priced && (attribute === "price" || attribute === "rating" || attribute === "availability"),
            cause: f ? { finding_id: f.finding_id, rule_code: f.rule_code, severity: f.severity, title: f.title } : null,
          };
        });
      const sc = scorecards(p, ws.plan, { timeframe, engines: [], topics: [] }, ws.timezone);
      const score = sc.blended.metrics.rendering_quality;
      const mentions = sc.blended.metrics.mentions_total;
      const body: RenderingQuality = {
        project_id: p.id,
        timeframe,
        window: { from: new Date(to.getTime() - days * 86_400_000).toISOString(), to: to.toISOString(), timezone: ws.timezone },
        rich_rendering_engines: rich,
        engines: PLAN_ENGINES[ws.plan].map((e) => {
          const priced = rich.includes(e);
          return { engine_key: e, display_name: null, renders_attributes: priced, has_priced_elements: priced, score: priced ? score : null, mentions_counted: priced ? mentions : 0, attributes: attributesFor(priced), data_source: "demo" };
        }),
        blended: { score, mentions_counted: mentions, attributes: attributesFor(true), data_source: "demo" },
      };
      return json(body);
    },
  ],
  // analytics
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/scorecards$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      const refused = p ? (rangeRefusal(ctx.url, ws.plan) ?? topicsRefusal(ctx.url, p)) : null;
      if (refused) return refused;
      return p ? json(scorecards(p, ws.plan, filters(ctx.url), ws.timezone)) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/growth-map$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      const timeframe = ctx.url.searchParams.get("timeframe") ?? "90d";
      const refused = p ? (rangeRefusal(ctx.url, ws.plan) ?? topicsRefusal(ctx.url, p)) : null;
      if (refused) return refused;
      // STORY-066 — as the API: granularity is auto-selected, and one the timeframe does not select is refused.
      const granularity = ctx.url.searchParams.get("granularity");
      const served = Object.hasOwn(GROWTH_MAP_GRANULARITY, timeframe) ? GROWTH_MAP_GRANULARITY[timeframe as keyof typeof GROWTH_MAP_GRANULARITY] : undefined;
      if (granularity !== null && granularity !== served) return problem(400, "validation_failed", `timeframe ${timeframe} is served at ${served ?? "no"} granularity`);
      return p ? json(growthMap(p, ws.plan, { ...filters(ctx.url), timeframe }, ws.timezone)) : problem(404, "not_found", "Project not found.");
    },
  ],
  // tracking
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/runs\/estimate$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      return p ? json(estimate(ws, p)) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/runs$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      if (!p) return problem(404, "not_found", "Project not found.");
      const est = estimate(ws, p);
      const shown = Number(ctx.req.headers.get("x-nominara-confirmed-credits"));
      if (!ctx.req.headers.get("idempotency-key")) return problem(400, "validation_failed", "Idempotency-Key is required.");
      if (shown !== est.credits) return problem(409, "price_changed", "The price changed. Review the new figure.", { shown, recomputed: est.credits, reason: "plan_changed" });
      if (est.wallet.shortfall) {
        const w = state().wallets.get(ws.id)!;
        return problem(
          402,
          "insufficient_credits",
          `This action needs ${est.credits} Action Credits. Your wallet has ${available(w)} available.`,
          { required: est.credits, available: available(w), wallet: { included_balance: w.included, purchased_balance: w.purchased, reserved: w.reserved, cycle_end: w.cycleEnd }, packs: CREDIT_PACKS },
          { kind: "purchase_credits", url: "/settings/billing" },
        );
      }
      state().wallets.get(ws.id)!.reserved += est.credits;
      ledger(ws.id, { entry_type: "reserve", action_code: "manual_scan", credits: -est.credits, project_id: p.id, reference_type: "run" });
      const r = newRun(p, "manual", est.credits, 6000, 20000);
      return json(runPublic(r), 202, walletHeaders(ws.id));
    },
  ],
  // STORY-195 AC4 (decision 96b): the free retry of a project's FIRST run, once, when it failed completely. Refusals are 409 conflict with details.reason, in the API's order.
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/runs\/retry$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      if (!ctx.req.headers.get("idempotency-key")) return problem(400, "validation_failed", "Idempotency-Key is required.");
      const runs = [...state().runs.values()].filter((r) => r.run.project_id === p.id).sort((a, b) => a.queuedAt - b.queuedAt);
      const first = runs[0];
      const refuse = (reason: string, message: string) => problem(409, "conflict", message, { reason });
      if (!first) return refuse("no_first_run", "this project has no first run to retry");
      if (runs.some((r) => r.retryOf === first.run.run_id)) return refuse("retry_already_used", "the free retry of this project's first run has already been used");
      if (!first.settled) return refuse("run_in_progress", "this project's first run has not finished");
      if (first.run.status !== "failed") return refuse("not_all_degraded", "this project's first run did not end with every engine degraded");
      if (runs.length > 1) return refuse("run_since_first_run", "this project has run since its first run");
      const r = newRun(p, "scheduled", 0, 2000, 10000, { retryOf: first.run.run_id });
      return json(runPublic(r), 202);
    },
  ],
  [
    "GET",
    /^\/v1\/runs\/([^/]+)$/,
    (ctx, m) => {
      const r = state().runs.get(m[1]!);
      return r && r.workspaceId === ctx.workspaceId ? json(runPublic(r)) : problem(404, "not_found", "Run not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/runs\/([^/]+)\/cancel$/,
    (ctx, m) => {
      const r = state().runs.get(m[1]!);
      if (!r || r.workspaceId !== ctx.workspaceId) return problem(404, "not_found", "Run not found.");
      if (r.settled) return problem(409, "conflict", "The scan has already finished or been cancelled.", { current_state: r.run.status });
      r.settled = true;
      r.run.status = "canceled";
      r.run.finished_at = new Date().toISOString();
      r.run.eta_ms = null;
      state().wallets.get(r.workspaceId)!.reserved -= r.reservation;
      return json(runPublic(r), 200, walletHeaders(r.workspaceId));
    },
  ],
  // The API answers an undo with 200 {run, credits_refunded, refusal}: a refusal is a code, not an error.
  [
    "POST",
    /^\/v1\/runs\/([^/]+)\/undo$/,
    (ctx, m) => {
      const r = state().runs.get(m[1]!);
      if (!r || r.workspaceId !== ctx.workspaceId) return problem(404, "not_found", "Run not found.");
      const refuse = (refusal: "action_was_confirmed" | "work_started" | "window_closed") => json({ run: runPublic(r), credits_refunded: 0, refusal }, 200, walletHeaders(r.workspaceId));
      if (r.reservation > ESCALATION.absoluteCredits) return refuse("action_was_confirmed");
      if (r.settled && r.run.status !== "canceled") return refuse("work_started");
      if (r.settled) return refuse("window_closed");
      if (Date.now() >= r.startsAt) return refuse("work_started");
      r.settled = true;
      r.run.status = "canceled";
      r.run.finished_at = new Date().toISOString();
      state().wallets.get(r.workspaceId)!.reserved -= r.reservation;
      return json({ run: runPublic(r), credits_refunded: r.reservation, refusal: null }, 200, walletHeaders(r.workspaceId));
    },
  ],
  // trust, tools, command
  [
    "GET",
    /^\/v1\/trust\/access-grants$/,
    (ctx) => {
      // Active grants of THIS workspace only (revoked_at IS NULL AND expires_at > now()); no requested_by / approved_by.
      const rows = (ctx.workspaceId ? (state().supportGrants.get(ctx.workspaceId) ?? []) : [])
        .filter((g) => g.revoked_at === null && Date.parse(g.expires_at) > Date.now())
        .map(({ revoked_at: _revoked, ...g }) => g satisfies AccessGrant);
      return json(rows, 200, {}, { cursor_next: null, has_more: false, limit: 50 });
    },
  ],
];

export async function demoFetch(req: Request, opts: { hybrid?: boolean } = {}): Promise<Response> {
  const url = new URL(req.url);
  const hybrid = opts.hybrid === true;
  const sid = (req.headers.get("cookie") ?? "").match(new RegExp(`${SESSION}=([^;]+)`))?.[1] ?? null;
  // Hybrid (NEW-A-16): the caller's real session is the API's, not ours. The route is answered as the
  // seeded demo user in the seeded workspace, and the answer is marked and carries no wallet figures.
  const session = hybrid ? { userId: userByEmail(DEMO_EMAIL, false) ?? "u-demo", workspaceId: DEMO_WORKSPACE_ID } : sid ? state().sessions.get(sid) : undefined;
  let body: unknown = undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const text = await req.text();
    body = text ? JSON.parse(text) : {};
  }
  for (const [method, re, handler, opts] of [...coreRoutes, ...sectionRoutes]) {
    if (method !== req.method) continue;
    const m = url.pathname.match(re);
    if (!m) continue;
    if (opts?.auth !== false && !session) return problem(401, "unauthenticated", "Sign in to continue.");
    const ctx: Ctx = { req, url, userId: session?.userId ?? null, sid, workspaceId: session?.workspaceId ?? null, body, hybrid };
    const res = await handler(ctx, [...m]);
    const headers = new Headers(res.headers);
    if (hybrid) {
      for (const k of [...headers.keys()]) if (k.startsWith("x-nominara-credits-") || k === "x-nominara-plan") headers.delete(k);
      headers.set(DEMO_SOURCE_HEADER, "demo");
    } else for (const [k, v] of Object.entries(walletHeaders(ctx.workspaceId))) if (!headers.has(k)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  }
  const miss = problem(404, "not_found", `No demo route for ${req.method} ${url.pathname}.`);
  if (hybrid) miss.headers.set(DEMO_SOURCE_HEADER, "demo");
  return miss;
}

/** Demo realtime: the SSE route subscribes here for the caller's workspace. */
export function demoSession(cookieHeader: string | null): { workspaceId: string | null } | null {
  const sid = (cookieHeader ?? "").match(new RegExp(`${SESSION}=([^;]+)`))?.[1];
  const s = sid ? state().sessions.get(sid) : undefined;
  return s ? { workspaceId: s.workspaceId } : null;
}

/**
 * STORY-090 AC9: the API's judgement of `timeframe=custom&from&to` (contracts/analytics/custom-range.schema.ts and src/lib/analytics/custom-range.ts): a 400 with ONE issue
 * naming the field and the boundary, never a trimmed range. A preset with dates, a missing date and an inverted range are refused before the plan's bounds are asked.
 */
function rangeRefusal(url: URL, plan: Tier) {
  const timeframe = url.searchParams.get("timeframe") ?? "30d";
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const issue = (field: string, message: string) => problem(400, "validation_failed", message, { issues: [{ path: [field], message }] });
  if (timeframe !== "custom") return from !== null ? issue("from", "from is only valid with timeframe=custom") : to !== null ? issue("to", "to is only valid with timeframe=custom") : null;
  if (from === null) return issue("from", "from is required when timeframe is custom");
  if (to === null) return issue("to", "to is required when timeframe is custom");
  if (!isDay(from)) return issue("from", "from must be a date (YYYY-MM-DD)");
  if (!isDay(to)) return issue("to", "to must be a date (YYYY-MM-DD)");
  if (from > to) return issue("from", "from must not be after to");
  const today = new Date().toISOString().slice(0, 10);
  if (to > today) return issue("to", `to cannot be after today (${today})`);
  const days = planValue(plan, "retention.rollups_days");
  if (typeof days === "number") {
    const earliest = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
    if (from < earliest) return issue("from", `from is before your plan's retention: the earliest day available is ${earliest} (${days} days)`);
  }
  if (customRangeDays(from, to) > 366) return issue("to", "a custom range covers at most 366 days");
  return null;
}

export const DEMO_SESSION_COOKIE = SESSION;
