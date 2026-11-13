/**
 * DEMO ONLY. Reports, share tokens, scheduled reports and the agency theme
 * (integrations-and-sharing §2–§5). Exports are real files: CSV text and a minimal valid PDF.
 */
import type { DemoScheduledReport as ScheduledReport } from "./models";
import type { MethodologyFooter, PortalTab, ReportSection, ShareToken } from "@/lib/api/contract";
import type { AgencyThemeAdmin } from "@/lib/api/contract";
import { engineLabel } from "@/lib/engines";
import { scorecards } from "./data";
import { PLAN_ENGINES, planValue, type Tier } from "./plans";
import { DAY, hash } from "./random";
import type { DemoProject, DemoWorkspace } from "./state";
import { tasksOf } from "./tasks";

type WsExt = DemoWorkspace & {
  themes?: AgencyThemeAdmin[];
  shareTokens?: (ShareToken & { secret_hash: string; password: string | null })[];
  schedules?: ScheduledReport[];
  pdfUsed?: number;
  /** STORY-180: the stored artifact behind each export's download_url (the API keeps it in object storage). */
  artifacts?: Map<string, { filename: string; mime: string; bytes: Uint8Array; link_revoked_at: string | null }>;
};

export const SECTION_LABEL: Record<ReportSection, string> = { overview: "Visibility overview", growth_map: "Growth Map", matrix: "Prompt matrix", competitors: "Competitors", sources: "Sources", tasks: "Action plan", aux: "AUX health", attribution: "Attribution" };

/** Demo only: the bytes of an uploaded logo, by `${workspace}:${theme}`. The admin theme carries the API's path; the portal gets a data URL. */
export const demoLogoData = new Map<string, string>();
/** Demo only: the bytes behind each stored slot, by `${workspace}:${theme}:${slot}`, served raw by GET /v1/themes/{id}/assets/{slot} as the API does. */
// On globalThis like the rest of the demo state: the server action that stores an upload and the route handler that serves it are separate module graphs in `next dev`.
const demoGlobal = globalThis as unknown as { __demoThemeAssets?: Map<string, { type: string; base64: string }> };
export const demoAssetData = (demoGlobal.__demoThemeAssets ??= new Map());

export function themesOf(ws: WsExt): AgencyThemeAdmin[] {
  ws.themes ??= [
    { theme_id: "thm_apex", name: "Apex default", is_default: true, color_primary: "#0f766e", color_accent: "#b45309", color_bg: "#ffffff", color_fg: "#0f172a", font_family: "Geist", logo_url: null, hide_nominara_brand: false, custom_css: null, email_from_name: null, email_reply_to: null, email_footer_html: null, logo_dark_url: null, favicon_url: null },
  ];
  return ws.themes!;
}

export function footerFor(p: DemoProject, ws: DemoWorkspace, timeframe: MethodologyFooter["timeframe"]): MethodologyFooter {
  const sc = scorecards(p, ws.plan, { timeframe, engines: [], topics: [] }, ws.timezone);
  const engines = [...PLAN_ENGINES[ws.plan]] as string[];
  return {
    // Absent is not "now": a project that has never run has no data-through date and no capture ratio.
    data_through: p.lastRunAt === null ? null : new Date(p.lastRunAt).toISOString().slice(0, 10),
    engines,
    // The demo is demo data throughout: every engine says so (live | demo | mixed | null).
    engine_data_sources: engines.map((engine_key) => ({ engine_key, data_source: "demo" as const })),
    timeframe,
    sample_size: sc.blended.metrics.cells_total,
    live_capture_ratio: p.lastRunAt !== null && p.profile ? 0.82 : null,
    scoring_version: "v1",
    weight_overrides: null,
    note: "Visibility Score = 40% presence, 25% share of voice, 20% owned-citation share, 15% sentiment quality. Absent answers count as zero; failed captures are excluded. Milestone impacts are observational; concurrent changes are not controlled for.",
  };
}

export function footerLines(f: MethodologyFooter): string[] {
  return [
    `Data through ${f.data_through ?? "—"} · ${f.timeframe} · ${f.sample_size} answers · live-capture ratio ${f.live_capture_ratio === null ? "—" : `${Math.round(f.live_capture_ratio * 100)}%`} · scoring ${f.scoring_version}${f.weight_overrides ? " · custom weights" : ""}`,
    `Engines: ${f.engines.map((k) => `${engineLabel(k)} (${f.engine_data_sources.find((s) => s.engine_key === k)?.data_source ?? "no data"})`).join(", ")}`,
    f.note,
  ];
}

export function pdfCap(plan: Tier): number | null {
  const v = planValue(plan, "exports.pdf_per_cycle");
  return typeof v === "number" ? v : null;
}

export function reportRows(p: DemoProject, ws: DemoWorkspace, timeframe: string, sections: ReportSection[], hideCompetitors: boolean): string[][] {
  const sc = scorecards(p, ws.plan, { timeframe, engines: [], topics: [] }, ws.timezone);
  const rows: string[][] = [];
  if (sections.includes("overview")) {
    rows.push(["section", "engine", "visibility_score", "presence_rate", "share_of_voice", "sentiment", "citation_share", "answers"]);
    for (const e of [sc.blended, ...sc.engines]) rows.push(["overview", e.engine_key, String(e.visibility_score ?? ""), String(e.metrics.presence_rate ?? ""), String(e.metrics.share_of_voice ?? ""), String(e.metrics.sentiment_score ?? ""), String(e.metrics.citation_share ?? ""), String(e.metrics.cells_total)]);
  }
  if (sections.includes("tasks")) {
    rows.push(["section", "ref", "title", "status", "severity", "impact", "rule"]);
    for (const t of tasksOf(p)) rows.push(["tasks", t.short_ref, t.title, t.status, t.severity ?? "", String(t.impact_score), t.rule_code ?? ""]);
  }
  if (sections.includes("competitors") && !hideCompetitors) {
    rows.push(["section", "entity", "baseline"]);
    for (const c of p.competitors) rows.push(["competitors", c.name, String(c.base)]);
  }
  return rows;
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function csvOf(rows: string[][], footer: MethodologyFooter): string {
  return [...rows.map((r) => r.map(csvCell).join(",")), "", ...footerLines(footer).map((l) => `# ${csvCell(l)}`)].join("\n");
}

/** A minimal, valid single-page PDF (Helvetica text). Enough for the demo to download a real file. */
export function pdfOf(title: string, lines: string[], footer: MethodologyFooter): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, "-");
  const body = [`BT /F1 16 Tf 50 790 Td (${esc(title)}) Tj ET`];
  let y = 760;
  for (const l of lines.slice(0, 40)) {
    body.push(`BT /F1 10 Tf 50 ${y} Td (${esc(l).slice(0, 110)}) Tj ET`);
    y -= 15;
  }
  let fy = 70;
  for (const l of footerLines(footer)) {
    for (let i = 0; i < l.length; i += 120) {
      body.push(`BT /F1 7 Tf 50 ${fy} Td (${esc(l.slice(i, i + 120))}) Tj ET`);
      fy -= 9;
    }
  }
  const stream = body.join("\n");
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

// ── share tokens ─────────────────────────────────────────────────────────────────────────────────
export function tokensOf(ws: WsExt) {
  ws.shareTokens ??= [];
  return ws.shareTokens;
}

export function publicToken(t: ShareToken & { secret_hash?: string; password?: string | null }): ShareToken {
  const { secret_hash: _s, password: _p, ...rest } = t as ShareToken & { secret_hash: string; password: string | null };
  return rest;
}

export function mintToken(ws: WsExt, b: { label: string; scope_project_ids: string[]; scope_tabs: PortalTab[]; hide_competitors: boolean; hide_costs: boolean; timeframe_lock: "30d" | "90d" | null; password: string | null; allowed_email_domains: string[]; max_views: number | null; expires_at: string | null; theme_id: string | null }) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const t = {
    id: crypto.randomUUID(),
    label: b.label,
    token_prefix: secret.slice(0, 8),
    scope_project_ids: b.scope_project_ids,
    scope_tabs: b.scope_tabs,
    hide_competitors: b.hide_competitors,
    hide_costs: b.hide_costs,
    timeframe_lock: b.timeframe_lock,
    // As the API: null means "no pin", and the portal then renders in whichever theme is the default.
    theme_id: b.theme_id,
    password_required: b.password !== null,
    allowed_email_domains: b.allowed_email_domains,
    max_views: b.max_views,
    view_count: 0,
    expires_at: b.expires_at,
    revoked_at: null,
    created_at: new Date().toISOString(),
    last_viewed_at: null,
    secret_hash: String(hash(secret)),
    password: b.password,
  };
  tokensOf(ws).unshift(t);
  return { token: publicToken(t), secret };
}

export function findTokenBySecret(all: Iterable<WsExt>, secret: string) {
  for (const ws of all) {
    const t = tokensOf(ws).find((x) => x.secret_hash === String(hash(secret)));
    if (t) return { ws, t };
  }
  return null;
}

// ── scheduled reports ────────────────────────────────────────────────────────────────────────────
export function schedulesOf(ws: WsExt, projects: DemoProject[]): ScheduledReport[] {
  if (!ws.schedules) {
    const hub = projects.find((p) => p.slug === "hubspot-crm");
    const now = Date.now();
    ws.schedules = hub
      ? [
          {
            id: "sch_hub_monthly",
            label: "HubSpot CRM — monthly client report",
            project_ids: [hub.id],
            sections: ["overview", "growth_map", "sources", "tasks"],
            cadence: "monthly",
            day: 1,
            hour: 8,
            format: "pdf",
            recipients: ["marketing@hubspot-client.test", "cmo@hubspot-client.test"],
            timeframe: "30d" as const,
            theme_id: null,
            paused: false,
            next_run_at: new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() + 1, 1, 12)).toISOString(),
            deliveries: [
              { delivery_id: "dl3", at: new Date(now - 6 * DAY).toISOString(), status: "delivered", reason: null, recipients: 2 },
              { delivery_id: "dl2", at: new Date(now - 36 * DAY).toISOString(), status: "failed", reason: "cmo@hubspot-client.test bounced (mailbox full). The address is suppressed until you edit it.", recipients: 1 },
              { delivery_id: "dl1", at: new Date(now - 66 * DAY).toISOString(), status: "delivered", reason: null, recipients: 2 },
            ],
          },
        ]
      : [];
  }
  return ws.schedules;
}

export function nextRun(cadence: ScheduledReport["cadence"], day: number, hour: number, from = Date.now()): string {
  const d = new Date(from);
  if (cadence === "weekly" || cadence === "biweekly") {
    const add = (day - d.getUTCDay() + 7) % 7 || 7;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + add, hour)).toISOString();
  }
  const months = cadence === "quarterly" ? 3 - (d.getUTCMonth() % 3) : 1;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, Math.min(day, 28), hour)).toISOString();
}

export type { WsExt };
