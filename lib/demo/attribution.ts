/** DEMO ONLY. Outcome attribution (scoring-models §11): a measured floor, never extrapolated. */
import type { AttributionConfig, AttributionPattern, AttributionReport, AttributionRow } from "@/lib/api/contract";
import { DAY, hash, isoDay } from "./random";
import { gscConnected } from "./gsc";
import type { DemoProject } from "./state";

type Ext = DemoProject & { attribution?: { enabledAt: number; siteToken: string; origins: string[] } };

/** HubSpot and Stripe ship with tracking installed; other projects start without it. */
function configOf(p: Ext) {
  if (!p.attribution && (p.slug === "hubspot-crm" || p.slug === "stripe-payments")) p.attribution = { enabledAt: (p.lastRunAt ?? Date.now()) - 60 * DAY, siteToken: `st_${(hash(p.id) >>> 0).toString(36)}`, origins: [`https://${p.rootDomain}`] };
  return p.attribution ?? null;
}

const ATTRIBUTION_FLOOR = "Figures are measured counts and a floor: sessions whose referrer was stripped appear as unattributed direct and are not estimated into the AI total.";
const SUBSTITUTION_NOTE = "Citations rose while AI-referred sessions fell on this page. The two moved together; this is an observation, and other explanations cannot be ruled out.";


/** The served shape: `config: null` is "nothing connected". The demo's beacon turns live 10 seconds after set-up. */
export function attributionConfig(p: Ext): AttributionConfig | null {
  const c = configOf(p);
  if (!c) return null;
  const receiving = Date.now() - c.enabledAt > 10_000;
  const at = new Date(c.enabledAt).toISOString();
  return {
    id: `ac_${c.siteToken}`,
    project_id: p.id,
    method: "script",
    site_token: c.siteToken,
    allowed_origins: c.origins,
    conversion_events: [],
    ga4_property_id: null,
    credentials_stored: false,
    status: receiving ? "receiving" : "pending",
    receiving,
    first_event_at: receiving ? at : null,
    last_event_at: receiving ? new Date(Date.now() - 4 * 60_000).toISOString() : null,
    snippet: `<script async src="https://t.nominara.com/a.js" data-site="${c.siteToken}"></script>`,
    created_at: at,
  };
}

export function enableAttribution(p: Ext, origins: string[]): AttributionConfig {
  configOf(p);
  p.attribution ??= { enabledAt: Date.now(), siteToken: `st_${(hash(p.id + Date.now()) >>> 0).toString(36)}`, origins };
  return attributionConfig(p)!;
}

export function hasAttribution(p: Ext): boolean {
  return configOf(p) !== null;
}

export function disableAttribution(p: Ext) {
  configOf(p);
  p.attribution = undefined;
}

const MIN_SESSIONS = 30;

type Page = { path: string; citations: number; cp: number; sessions: number; sp: number; conv: number; imp: number };
const HUBSPOT_PAGES: Page[] = [
    { path: "/products/crm", citations: 41, cp: 35, sessions: 612, sp: 540, conv: 28, imp: 5200 },
    { path: "/pricing", citations: 18, cp: 14, sessions: 204, sp: 262, conv: 6, imp: 3100 },
    { path: "/integrations", citations: 9, cp: 9, sessions: 118, sp: 108, conv: 4, imp: 2400 },
    { path: "/blog/crm-buyers-guide", citations: 12, cp: 9, sessions: 86, sp: 82, conv: 2, imp: 1700 },
    { path: "/security", citations: 3, cp: 3, sessions: 4, sp: 2, conv: 0, imp: 0 },
    { path: "/legacy", citations: 0, cp: 0, sessions: 0, sp: 0, conv: 0, imp: 0 },
  ];
/** Demo pages for stripe.com: one substitution candidate (citations up, AI sessions down), one below the 30-session evidence minimum, one never cited. */
const STRIPE_PAGES: Page[] = [
  { path: "/payments", citations: 52, cp: 44, sessions: 734, sp: 688, conv: 31, imp: 6400 },
  { path: "/pricing", citations: 23, cp: 17, sessions: 241, sp: 318, conv: 7, imp: 3800 },
  { path: "/docs/payments/accept-a-payment", citations: 15, cp: 15, sessions: 162, sp: 149, conv: 9, imp: 2900 },
  { path: "/guides/payment-methods", citations: 11, cp: 8, sessions: 93, sp: 88, conv: 3, imp: 1800 },
  { path: "/legal/ssa", citations: 3, cp: 3, sessions: 5, sp: 3, conv: 0, imp: 0 },
  { path: "/newsroom", citations: 0, cp: 0, sessions: 0, sp: 0, conv: 0, imp: 0 },
];


/** scoring-models §11 pattern lookup (the API's classifier: a side below its evidence minimum is insufficient_data). */
function pattern(citations: number, citationsPrior: number, sessions: number, sessionsPrior: number): AttributionPattern {
  if (citations < 1 || sessions < MIN_SESSIONS) return citations === 0 && sessions === 0 ? "invisible_both" : "insufficient_data";
  if (citations > citationsPrior && sessions < sessionsPrior) return "ai_substitution_candidate";
  return "dual_visibility";
}

export function attributionOf(p: Ext, timeframe: string): AttributionReport {
  const c = configOf(p);
  const days = timeframe === "7d" ? 7 : timeframe === "90d" ? 90 : 30;
  const gsc = gscConnected(p);
  if (!c && !gsc) return { window_days: days as 7 | 30 | 90, window_start: null, computed_at: null, gsc_connected: false, substitution_candidates: 0, measured_floor_note: ATTRIBUTION_FLOOR, totals: null, rows: [] };
  const k = days / 30;
  const now = p.lastRunAt ?? Date.now();
  const rows: AttributionRow[] = (p.slug === "stripe-payments" ? STRIPE_PAGES : HUBSPOT_PAGES).map((r) => {
    const sessions = c ? Math.round(r.sessions * k) : 0;
    const sessionsPrior = c ? Math.round(r.sp * k) : 0;
    const citations = Math.round(r.citations * k);
    const conv = c ? Math.round(r.conv * k) : 0;
    const pt = pattern(citations, Math.round(r.cp * k), sessions, sessionsPrior);
    return {
      url: `https://${p.rootDomain}${r.path}`,
      citations,
      citations_prior: Math.round(r.cp * k),
      ai_sessions: sessions,
      ai_sessions_prior: sessionsPrior,
      conversions: conv,
      conversion_rate: sessions > 0 ? Math.round((conv / sessions) * 1000) / 1000 : null,
      gsc_ai_impressions: gsc ? Math.round(r.imp * k) : null,
      organic_clicks: gsc ? Math.round(r.imp * k * 0.04) : null,
      pattern: pt,
      flagged: pt === "ai_substitution_candidate",
      note: pt === "ai_substitution_candidate" ? SUBSTITUTION_NOTE : null,
    };
  });
  const sum = (f: (r: AttributionRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const fig = (current: number, prior: number) => (c ? { current, prior, delta: current - prior, delta_pct: prior === 0 ? null : Math.round(((current - prior) / prior) * 1000) / 1000 } : { current: null, prior: null, delta: null, delta_pct: null });
  const sessions = sum((r) => r.ai_sessions);
  const sessionsPrior = sum((r) => r.ai_sessions_prior);
  const conversions = sum((r) => r.conversions);
  const split: [NonNullable<AttributionReport["totals"]>["by_engine"][number]["referrer_class"], number][] = [["chatgpt", 0.6], ["perplexity", 0.25], ["gemini", 0.15]];
  const totals: AttributionReport["totals"] = {
    measured_from: c ? isoDay(now - 120 * DAY) : null,
    measured_to: c ? isoDay(now) : null,
    ai_sessions: fig(sessions, sessionsPrior),
    conversions: fig(conversions, Math.round(conversions * 0.9)),
    conversion_rate: c && sessions > 0 ? Math.round((conversions / sessions) * 1000) / 1000 : null,
    conversion_rate_prior: c && sessionsPrior > 0 ? Math.round(((conversions * 0.9) / sessionsPrior) * 1000) / 1000 : null,
    by_engine: split.map(([referrer_class, share]) => ({ referrer_class, sessions: fig(Math.round(sessions * share), Math.round(sessionsPrior * share)), conversions: fig(Math.round(conversions * share), Math.round(conversions * 0.9 * share)) })),
    unattributed: { sessions: fig(Math.round(sessions * 1.6), Math.round(sessionsPrior * 1.5)), conversions: fig(Math.round(conversions * 1.2), Math.round(conversions * 1.1)) },
  };
  return {
    window_days: days as 7 | 30 | 90,
    window_start: isoDay(now - days * DAY),
    computed_at: new Date(now).toISOString(),
    gsc_connected: gsc,
    substitution_candidates: rows.filter((r) => r.flagged).length,
    measured_floor_note: ATTRIBUTION_FLOOR,
    totals,
    rows,
  };
}
