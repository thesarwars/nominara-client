/** DEMO ONLY. Report exports, share tokens, scheduled reports, theme (api-specification §3 Agency, sharing & portal). */
import type { DemoScheduledReport as ScheduledReport } from "../models";
import type { PortalTab, ReportExport, ReportSection, ShareTokenView } from "@/lib/api/contract";
import { APP_URL, json, jsonPage, problem, projectOf, workspaceOf, type Route } from "../http";
import { planValue } from "../plans";
import { DAY } from "../random";
import { csvOf, footerFor, mintToken, nextRun, pdfCap, pdfOf, publicToken, reportRows, schedulesOf, SECTION_LABEL, themesOf, tokensOf, type WsExt } from "../reports";
import { state } from "../state";
import { accessOf } from "@/lib/permissions/can";

const TIMEFRAMES = ["24h", "7d", "30d", "90d"] as const;
const SECTIONS: ReportSection[] = ["overview", "growth_map", "matrix", "competitors", "sources", "tasks", "aux"];
const TABS: PortalTab[] = ["overview", "growth_map", "matrix", "sources", "tasks"];
const CADENCES: ScheduledReport["cadence"][] = ["weekly", "biweekly", "monthly", "quarterly"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function shareLimit(plan: string): number | null | false {
  const v = planValue(plan as never, "share_links.enabled");
  if (v === false || v === undefined) return false;
  if (typeof v === "string" && /^\d+_active$/.test(v)) return Number(v.split("_")[0]);
  return null;
}

/** Keeps the artifact and points download_url at the app's download route for it. */
function store(ws: WsExt, body: ReportExport, mime: string, bytes: Uint8Array): ReportExport {
  (ws.artifacts ??= new Map()).set(body.export_id, { filename: body.filename, mime, bytes, link_revoked_at: null });
  return { ...body, download_url: `${APP_URL}/api/exports/${body.export_id}/download` };
}

export const reportRoutes: Route[] = [
  ["GET", /^\/v1\/agency\/theme$/, (ctx) => jsonPage(themesOf(workspaceOf(ctx) as WsExt), ctx.url)],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/reports\/methodology$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(footerFor(p, workspaceOf(ctx)!, TIMEFRAMES.find((t) => t === ctx.url.searchParams.get("timeframe")) ?? "30d")) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/reports\/export$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx) as WsExt;
      if (!p) return problem(404, "not_found", "Project not found.");
      const b = ctx.body as { format?: "pdf" | "csv"; sections?: ReportSection[]; timeframe?: string; hide_competitors?: boolean; hide_costs?: boolean };
      const sections = (b.sections ?? []).filter((s) => SECTIONS.includes(s));
      if (!sections.length) return problem(400, "validation_failed", "Pick at least one section.");
      const tf = TIMEFRAMES.find((t) => t === b.timeframe) ?? "30d";
      const footer = footerFor(p, ws, tf);
      const cap = pdfCap(ws.plan);
      if (b.format === "csv") {
        if (planValue(ws.plan, "exports.csv") !== true) return problem(403, "feature_not_in_plan", "CSV export is not in your plan.", { key: "exports.csv", min_plan: "growth" });
        const csv = csvOf(reportRows(p, ws, tf, sections, !!b.hide_competitors), footer);
        const body: ReportExport = { export_id: crypto.randomUUID(), format: "csv", filename: `${p.slug}-${tf}.csv`, download_url: "", footer, pdf: { used: ws.pdfUsed ?? 0, cap } };
        return json(store(ws, body, "text/csv;charset=utf-8", new TextEncoder().encode(csv)), 201);
      }
      if (cap === 0) return problem(403, "feature_not_in_plan", "PDF export is not in your plan.", { key: "exports.pdf_per_cycle", min_plan: "growth" });
      if (cap !== null && (ws.pdfUsed ?? 0) >= cap) return problem(429, "quota_exceeded", `You've used all ${cap} PDF exports this cycle.`, { key: "exports.pdf_per_cycle", limit: cap, resets_at: state().wallets.get(ws.id)?.cycleEnd });
      ws.pdfUsed = (ws.pdfUsed ?? 0) + 1;
      const lines = sections.map((s) => `- ${SECTION_LABEL[s]}`);
      const pdf = pdfOf(`${p.name} — AI visibility report (${tf})`, ["Sections:", ...lines], footer);
      const body: ReportExport = { export_id: crypto.randomUUID(), format: "pdf", filename: `${p.slug}-${tf}.pdf`, download_url: "", footer, pdf: { used: ws.pdfUsed, cap } };
      return json(store(ws, body, "application/pdf", pdf), 201);
    },
  ],
  // STORY-180: the API answers 302 to a 15-minute presign. The demo has no object store, so it answers the bytes.
  [
    "GET",
    /^\/v1\/exports\/([^/]+)\/download$/,
    (ctx, m) => {
      const a = (workspaceOf(ctx) as WsExt | null)?.artifacts?.get(m[1]!);
      if (!a) return problem(404, "not_found", "Export not found.");
      return new Response(a.bytes as BodyInit, { status: 200, headers: { "content-type": a.mime, "content-disposition": `attachment; filename="${a.filename}"` } });
    },
  ],
  // STORY-180: owner/admin only (agency:branding). Revoking twice answers the first revocation.
  [
    "POST",
    /^\/v1\/exports\/([^/]+)\/revoke-link$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as WsExt | null;
      if (!ws) return problem(404, "not_found", "Export not found.");
      if (accessOf(ws.members.find((x) => x.userId === ctx.userId)?.role, "agency:branding") !== "allow") return problem(403, "forbidden", "Revoking a report link needs agency:branding (owner or admin).");
      const a = ws.artifacts?.get(m[1]!);
      if (!a) return problem(404, "not_found", "Export not found.");
      a.link_revoked_at ??= new Date().toISOString();
      return json({ export_id: m[1]!, link_revoked_at: a.link_revoked_at });
    },
  ],
  // share tokens
  ["GET", /^\/v1\/share-tokens$/, (ctx) => jsonPage(tokensOf(workspaceOf(ctx) as WsExt).map(publicToken), ctx.url)],
  [
    "POST",
    /^\/v1\/share-tokens$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as WsExt;
      const limit = shareLimit(ws.plan);
      if (limit === false) return problem(403, "feature_not_in_plan", "Share links are not in your plan.", { key: "share_links.enabled", min_plan: "growth" });
      const active = tokensOf(ws).filter((t) => !t.revoked_at && (!t.expires_at || Date.parse(t.expires_at) > Date.now())).length;
      if (limit !== null && active >= limit) return problem(403, "entitlement_exceeded", `Your plan allows ${limit} active share links.`, { key: "share_tokens.max_active", limit, current: active });
      const b = ctx.body as { theme_id?: string | null; label?: string; scope_project_ids?: string[]; scope_tabs?: PortalTab[]; hide_competitors?: boolean; hide_costs?: boolean; timeframe_lock?: "30d" | "90d" | null; password?: string | null; acknowledge_no_password?: boolean; allowed_email_domains?: string[]; max_views?: number | null; expires_at?: string | null };
      if (!b.label?.trim()) return problem(400, "validation_failed", "A share link needs a label.");
      const projects = (b.scope_project_ids ?? []).filter((id) => projectOf(ctx, id));
      if (!projects.length) return problem(400, "validation_failed", "Pick at least one project.");
      const tabs = (b.scope_tabs ?? []).filter((t) => TABS.includes(t));
      if (!tabs.length) return problem(400, "validation_failed", "Pick at least one section.");
      if (b.theme_id && !themesOf(ws).some((t) => t.theme_id === b.theme_id)) return problem(400, "validation_failed", "theme_id does not name a theme of this workspace", { issues: [{ path: ["theme_id"], message: "no such theme" }] });
      if (!b.password && !b.acknowledge_no_password) return problem(400, "validation_failed", "Set a password, or confirm that anyone with the link may view it.");
      if (b.password && b.password.length < 8) return problem(400, "validation_failed", "Use at least 8 characters for the password.");
      const minted = mintToken(ws, {
        label: b.label.trim(),
        scope_project_ids: projects,
        scope_tabs: tabs,
        hide_competitors: !!b.hide_competitors,
        hide_costs: b.hide_costs !== false,
        timeframe_lock: b.timeframe_lock ?? null,
        password: b.password || null,
        allowed_email_domains: (b.allowed_email_domains ?? []).map((d) => d.trim().toLowerCase()).filter(Boolean),
        max_views: b.max_views ?? null,
        expires_at: b.expires_at ?? null,
        theme_id: b.theme_id ?? null,
      });
      return json({ ...minted, url: `${APP_URL}/r/${minted.secret}` }, 201);
    },
  ],
  [
    "DELETE",
    /^\/v1\/share-tokens\/([^/]+)$/,
    (ctx, m) => {
      const t = tokensOf(workspaceOf(ctx) as WsExt).find((x) => x.id === m[1]);
      if (!t) return problem(404, "not_found", "Share link not found.");
      t.revoked_at ??= new Date().toISOString();
      return json(publicToken(t));
    },
  ],
  [
    "GET",
    /^\/v1\/share-tokens\/([^/]+)\/views$/,
    (ctx, m) => {
      const t = tokensOf(workspaceOf(ctx) as WsExt).find((x) => x.id === m[1]);
      if (!t) return problem(404, "not_found", "Share link not found.");
      const views: ShareTokenView[] = Array.from({ length: t.view_count }, (_, i) => ({ at: new Date(Date.now() - i * 2 * DAY).toISOString(), ip: "203.0.113.x", geo: "US · NY", user_agent: "Chrome on macOS", pages: 3 + (i % 3), duration_s: 140 + i * 25, authenticated: false }));
      return jsonPage(views, ctx.url);
    },
  ],
  // scheduled reports
  ["GET", /^\/v1\/scheduled-reports$/, (ctx) => jsonPage(schedulesOf(workspaceOf(ctx) as WsExt, [...state().projects.values()].filter((p) => p.workspaceId === ctx.workspaceId)), ctx.url)],
  [
    "POST",
    /^\/v1\/scheduled-reports$/,
    (ctx) => {
      const ws = workspaceOf(ctx) as WsExt;
      const b = ctx.body as Partial<ScheduledReport>;
      if (!b.label?.trim()) return problem(400, "validation_failed", "A schedule needs a label.");
      if (!b.cadence || !CADENCES.includes(b.cadence)) return problem(400, "validation_failed", "Pick a cadence.");
      const recipients = (b.recipients ?? []).map((r) => r.trim()).filter(Boolean);
      if (!recipients.length || recipients.some((r) => !EMAIL.test(r))) return problem(400, "validation_failed", "Add at least one valid recipient email.");
      if (b.format !== "csv" && pdfCap(ws.plan) === 0) return problem(403, "feature_not_in_plan", "PDF reports are not in your plan.", { key: "exports.pdf_per_cycle", min_plan: "growth" });
      const s: ScheduledReport = {
        id: crypto.randomUUID(),
        label: b.label.trim(),
        project_ids: (b.project_ids ?? []).filter((id) => projectOf(ctx, id)),
        sections: (b.sections ?? []).filter((x) => SECTIONS.includes(x)),
        cadence: b.cadence,
        day: b.day ?? 1,
        hour: b.hour ?? 8,
        format: b.format ?? "pdf",
        recipients,
        timeframe: b.timeframe ?? "30d",
        theme_id: b.theme_id ?? null,
        paused: false,
        next_run_at: nextRun(b.cadence, b.day ?? 1, b.hour ?? 8),
        deliveries: [],
      };
      if (!s.project_ids.length || !s.sections.length) return problem(400, "validation_failed", "Pick at least one project and one section.");
      schedulesOf(ws, []).unshift(s);
      return json(s, 201);
    },
  ],
  [
    "PATCH",
    /^\/v1\/scheduled-reports\/([^/]+)$/,
    (ctx, m) => {
      const s = schedulesOf(workspaceOf(ctx) as WsExt, []).find((x) => x.id === m[1]);
      if (!s) return problem(404, "not_found", "Schedule not found.");
      const b = ctx.body as Partial<ScheduledReport>;
      if (typeof b.paused === "boolean") s.paused = b.paused;
      if (b.label?.trim()) s.label = b.label.trim();
      if (b.recipients) s.recipients = b.recipients;
      if (b.timeframe) s.timeframe = b.timeframe;
      s.next_run_at = s.paused ? null : nextRun(s.cadence, s.day, s.hour);
      return json(s);
    },
  ],
  [
    "DELETE",
    /^\/v1\/scheduled-reports\/([^/]+)$/,
    (ctx, m) => {
      const list = schedulesOf(workspaceOf(ctx) as WsExt, []);
      const i = list.findIndex((x) => x.id === m[1]);
      if (i < 0) return problem(404, "not_found", "Schedule not found.");
      list.splice(i, 1);
      return new Response(null, { status: 204 });
    },
  ],
  [
    "POST",
    /^\/v1\/scheduled-reports\/([^/]+)\/send-now$/,
    (ctx, m) => {
      const ws = workspaceOf(ctx) as WsExt;
      const s = schedulesOf(ws, []).find((x) => x.id === m[1]);
      if (!s) return problem(404, "not_found", "Schedule not found.");
      const cap = pdfCap(ws.plan);
      const capped = s.format !== "csv" && cap !== null && (ws.pdfUsed ?? 0) >= cap;
      if (!capped && s.format !== "csv") ws.pdfUsed = (ws.pdfUsed ?? 0) + 1;
      const delivery: ScheduledReport["deliveries"][number] = {
        delivery_id: crypto.randomUUID(),
        at: new Date().toISOString(),
        status: capped ? "skipped_cap" : "sending",
        reason: capped ? `PDF export cap of ${cap} reached; resets ${state().wallets.get(ws.id)?.cycleEnd}.` : null,
        recipients: capped ? 0 : s.recipients.length,
      };
      s.deliveries.unshift(delivery);
      const answer = json(delivery);
      // Like the real API: the row settles later. Demo has no mailer, so it settles to "logged".
      if (!capped) setTimeout(() => void (delivery.status = "logged"), 4000);
      return answer;
    },
  ],
];
