/**
 * DEMO ONLY. The client portal (integrations-and-sharing §3, page-inventory §16). Read-only by
 * construction: every route here is a GET except the session mint. Scope comes from the token row,
 * never from the request, and revocation, expiry and the view cap are checked on every request.
 */
import { json, problem, type Ctx, type Route } from "../http";
import { growthMap, scorecards } from "../data";
import { demoLogoData, footerFor, themesOf, tokensOf, type WsExt } from "../reports";
import { hash } from "../random";
import { sourceIndex } from "../sources";
import { state } from "../state";
import { tasksOf } from "../tasks";

const COOKIE = "nominara_portal";
const TTL = 4 * 3_600_000;
type PortalSession = { tokenId: string; wsId: string; until: number };
type Lock = { fails: number; until: number };
const g = globalThis as unknown as { __portal?: { sessions: Map<string, PortalSession>; locks: Map<string, Lock> } };
const store = () => (g.__portal ??= { sessions: new Map(), locks: new Map() });

function tokenFor(secret: string) {
  for (const ws of state().workspaces.values()) {
    const t = tokensOf(ws as WsExt).find((x) => x.secret_hash === String(hash(secret)));
    if (t) return { ws: ws as WsExt, t };
  }
  return null;
}

function usable(t: { revoked_at: string | null; expires_at: string | null; max_views: number | null; view_count: number }, counting: boolean) {
  if (t.revoked_at) return false;
  if (t.expires_at && Date.parse(t.expires_at) < Date.now()) return false;
  if (counting && t.max_views !== null && t.view_count >= t.max_views) return false;
  return true;
}

/** Revoked, expired or over its view cap: the API answers 401 token_revoked (api-specification §2) — never 410. */
const gone = () => problem(401, "token_revoked", "This link is no longer available.");
/** An unknown link and a wrong password are the same refusal, so the response is no oracle. */
const refused = () => problem(401, "unauthenticated", "The link or password is not valid.");

/** Resolves the portal session from its cookie and re-checks the token on every request (FR-AGY-01m). */
function portal(ctx: Ctx) {
  const sid = (ctx.req.headers.get("cookie") ?? "").match(new RegExp(`${COOKIE}=([^;]+)`))?.[1];
  const s = sid ? store().sessions.get(sid) : undefined;
  if (!s || s.until < Date.now()) return null;
  const ws = state().workspaces.get(s.wsId) as WsExt | undefined;
  const t = ws ? tokensOf(ws).find((x) => x.id === s.tokenId) : undefined;
  if (!ws || !t || !usable(t, false)) return "gone" as const;
  return { ws, t };
}

/** Seals a portal session for a token that has cleared its gate: counts the view and sets the scoped cookie. */
function open(hit: { ws: WsExt; t: NonNullable<ReturnType<typeof tokenFor>>["t"] }) {
  const sid = crypto.randomUUID();
  store().sessions.set(sid, { tokenId: hit.t.id, wsId: hit.ws.id, until: Date.now() + TTL });
  hit.t.view_count += 1;
  hit.t.last_viewed_at = new Date().toISOString();
  return json({ expires_at: new Date(Date.now() + TTL).toISOString() }, 200, { "set-cookie": `${COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL / 1000}` });
}

export const portalRoutes: Route[] = [
  [
    "POST",
    /^\/v1\/portal\/session$/,
    (ctx) => {
      const b = ctx.body as { secret?: string; password?: string; email?: string };
      const hit = b.secret ? tokenFor(b.secret) : null;
      if (!hit) return refused();
      if (!usable(hit.t, true)) return gone();
      const lock = store().locks.get(hit.t.id);
      if (lock && lock.until > Date.now()) return problem(429, "rate_limited", "Too many attempts. Try again later.", { retry_after_ms: lock.until - Date.now() });
      if (hit.t.password_required && b.password !== hit.t.password) {
        const l = store().locks.get(hit.t.id) ?? { fails: 0, until: 0 };
        l.fails += 1;
        if (l.fails >= 5) Object.assign(l, { fails: 0, until: Date.now() + 15 * 60_000 });
        store().locks.set(hit.t.id, l);
        return refused();
      }
      if (hit.t.allowed_email_domains.length) {
        const domain = b.email?.split("@")[1]?.toLowerCase();
        if (!domain) return problem(400, "validation_failed", "An email address is required for this link.", { issues: [{ path: ["email"], message: "required for this link" }] });
        // Owner decision 71 (b): an allowed address is answered 202 and no cookie; the cookie comes from /portal/session/verify.
        if (!hit.t.allowed_email_domains.includes(domain)) return refused();
        store().locks.delete(hit.t.id);
        return json({ code_sent: true }, 202);
      }
      store().locks.delete(hit.t.id);
      return open(hit);
    },
    { auth: false },
  ],
  [
    "POST",
    /^\/v1\/portal\/session\/verify$/,
    (ctx) => {
      const b = ctx.body as { secret?: string; password?: string; email?: string; code?: string };
      const hit = b.secret ? tokenFor(b.secret) : null;
      const domain = b.email?.split("@")[1]?.toLowerCase();
      if (!hit || !domain || !hit.t.allowed_email_domains.includes(domain)) return problem(401, "unauthenticated", "The link or code is not valid.");
      if (!usable(hit.t, true)) return gone();
      if (hit.t.password_required && b.password !== hit.t.password) return problem(401, "unauthenticated", "The link or code is not valid.");
      // DEMO ONLY: no mail is sent; the one code that verifies is 123456.
      if (b.code !== "123456") return problem(401, "unauthenticated", "The link or code is not valid.");
      return open(hit);
    },
    { auth: false },
  ],
  [
    "POST",
    /^\/v1\/portal\/telemetry$/,
    (ctx) => {
      // Decision 71(c): the beat names only a tab; the view is the cookie's. Demo has no view table, so the beat is accepted and not stored.
      const p = portal(ctx);
      if (!p) return problem(401, "unauthenticated", "Open the link and enter the password.");
      if (p === "gone") return gone();
      const tab = (ctx.body as { tab?: string } | null)?.tab;
      if (!tab || !p.t.scope_tabs.includes(tab as never)) return problem(403, "project_out_of_scope", "Not shared.");
      return json({ recorded: true });
    },
    { auth: false },
  ],
  [
    "GET",
    /^\/v1\/portal\/overview$/,
    (ctx) => {
      const p = portal(ctx);
      if (!p) return problem(401, "unauthenticated", "Open the link and enter the password.");
      if (p === "gone") return gone();
      const { ws, t } = p;
      const tf = t.timeframe_lock ?? ctx.url.searchParams.get("timeframe") ?? "90d";
      const base = themesOf(ws).find((x) => x.theme_id === t.theme_id) ?? themesOf(ws).find((x) => x.is_default) ?? themesOf(ws)[0]!;
      // Decision 71(a): the portal is served the logo enveloped as a data: URL; the admin theme only carries the authenticated path.
      // A portal viewer is never handed the agency's mail configuration or the editor-only asset paths (the API's portal theme schema).
      const { email_from_name: _f, email_reply_to: _r, email_footer_html: _h, logo_dark_url: _d, favicon_url: _i, ...portalTheme } = base;
      const theme = base.logo_url ? { ...portalTheme, logo_url: demoLogoData.get(`${ws.id}:${base.theme_id}`) ?? null } : portalTheme;
      const projects = t.scope_project_ids.map((id) => state().projects.get(id)).filter((x): x is NonNullable<typeof x> => !!x && x.workspaceId === ws.id);
      return json({
        agency: ws.name,
        theme,
        label: t.label,
        tabs: t.scope_tabs,
        hide_competitors: t.hide_competitors,
        hide_costs: t.hide_costs,
        timeframe: tf,
        timeframe_locked: t.timeframe_lock !== null,
        projects: projects.map((pr) => {
          const sc = scorecards(pr, ws.plan, { timeframe: tf, engines: [], topics: [] }, ws.timezone);
          return { id: pr.id, name: pr.name, visibility: sc.blended.visibility_score, delta: sc.blended.visibility_delta, confidence: sc.blended.confidence, sentiment: sc.blended.metrics.sentiment_score, citations: sc.blended.metrics.citations_total, footer: footerFor(pr, ws, (["24h", "7d", "30d", "90d"] as const).find((x) => x === tf) ?? "90d") };
        }),
      });
    },
    { auth: false },
  ],
  [
    "GET",
    /^\/v1\/portal\/(growth-map|tasks|sources|matrix)$/,
    (ctx, m) => {
      const p = portal(ctx);
      if (!p) return problem(401, "unauthenticated", "Open the link and enter the password.");
      if (p === "gone") return gone();
      const { ws, t } = p;
      const tab = m[1] === "growth-map" ? "growth_map" : m[1]!;
      if (!t.scope_tabs.includes(tab as never)) return problem(403, "project_out_of_scope", "Not shared.");
      const pr = state().projects.get(ctx.url.searchParams.get("project") ?? "");
      if (!pr || !t.scope_project_ids.includes(pr.id)) return problem(403, "project_out_of_scope", "Not shared.");
      const tf = t.timeframe_lock ?? ctx.url.searchParams.get("timeframe") ?? "90d";
      if (tab === "growth_map") {
        const gm = growthMap(pr, ws.plan, { timeframe: tf, engines: [], topics: [] }, ws.timezone);
        // hide_competitors replaces names with Competitor A/B/C (FR-WL-05).
        let n = 0;
        const series = gm.series.map((s) => (s.entity_type === "competitor" && t.hide_competitors ? { ...s, label: `Competitor ${String.fromCharCode(65 + n++)}` } : s));
        // Portal-hidden milestones are excluded at the query level, not hidden in the UI (FR-AGY-01r).
        return json({ ...gm, series, milestones: gm.milestones.filter((x) => x.visible_in_portal) });
      }
      if (tab === "tasks") {
        const tasks = tasksOf(pr);
        return json({ completed: tasks.filter((x) => x.status === "done").map((x) => ({ title: x.title, completed_at: x.completed_at, measured: x.measured })), open: tasks.filter((x) => x.status === "todo" || x.status === "in_progress" || x.status === "in_review").sort((a, b) => b.impact_score - a.impact_score).map((x) => ({ title: x.title, severity: x.severity, status: x.status })) });
      }
      if (tab === "sources") {
        const q = ctx.url.searchParams.get("timeframe");
        const win = t.timeframe_lock ?? q ?? "30d";
        // Mirrors the API: the index has no 24-hour window, so a 24-hour lock is refused, never widened (decision 83c).
        if (win === "24h") return problem(422, "validation_failed", "sources are measured over 7, 30 or 90 days", { issues: [{ path: ["timeframe"], message: "this link is locked to 24 hours, which has no source window" }] });
        const idx = sourceIndex(pr, win);
        // hide_costs drops the counts, hide_competitors drops a competitor's own domain.
        return json({ ...idx, domains: idx.domains.filter((x) => !(t.hide_competitors && x.source_class === "vendor_owned")).map(({ citations, prompts, ...rest }) => (t.hide_costs ? rest : { citations, prompts, ...rest })) });
      }
      const sc = scorecards(pr, ws.plan, { timeframe: tf, engines: [], topics: [] }, ws.timezone);
      return json({ engines: sc.engines.map((e) => ({ engine_key: e.engine_key, visibility_score: e.visibility_score, presence_rate: e.metrics.presence_rate, share_of_voice: e.metrics.share_of_voice, data_source: e.data_source })) });
    },
    { auth: false },
  ],
];
