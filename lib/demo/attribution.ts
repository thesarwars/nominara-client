/** DEMO ONLY. Outcome attribution (scoring-models §11): a measured floor, never extrapolated. */
import type { Attribution, AttributionConfig, AttributionPattern } from "@/lib/api/pending";
import { DAY, hash, isoDay } from "./random";
import type { DemoProject } from "./state";

type Ext = DemoProject & { attribution?: { enabledAt: number; siteToken: string } };

/** HubSpot ships with tracking installed; other projects start without it. */
function configOf(p: Ext) {
  if (!p.attribution && p.slug === "hubspot-crm") p.attribution = { enabledAt: (p.lastRunAt ?? Date.now()) - 60 * DAY, siteToken: `st_${(hash(p.id) >>> 0).toString(36)}` };
  return p.attribution ?? null;
}

export function attributionConfig(p: Ext): AttributionConfig {
  const c = configOf(p);
  const receiving = !!c && Date.now() - c.enabledAt > 10_000;
  return {
    enabled: !!c,
    snippet: c ? `<script async src="https://t.nominara.com/a.js" data-site="${c.siteToken}"></script>` : null,
    receiving,
    last_event_at: receiving ? new Date(Date.now() - 4 * 60_000).toISOString() : null,
    gsc: p.slug === "hubspot-crm" ? { connected: true, property: `sc-domain:${p.rootDomain}`, last_sync_at: new Date(Date.now() - 6 * 3_600_000).toISOString() } : { connected: false, property: null, last_sync_at: null },
  };
}

export function enableAttribution(p: Ext): AttributionConfig {
  configOf(p);
  p.attribution ??= { enabledAt: Date.now(), siteToken: `st_${(hash(p.id + Date.now()) >>> 0).toString(36)}` };
  return attributionConfig(p);
}

export function disableAttribution(p: Ext) {
  configOf(p);
  p.attribution = undefined;
}

/** scoring-models §11 pattern lookup. */
function pattern(citations: number, citationVelocity: number, sessions: number, sessionVelocityPct: number | null, n: number): AttributionPattern {
  if (citationVelocity > 0 && sessionVelocityPct !== null && sessionVelocityPct < -10 && n >= 30) return "ai_substitution_candidate";
  if (citations === 0 && sessions < 5) return "invisible_both";
  if (citations > 0 && sessions > 0) return "dual_visibility";
  if (citations === 0) return "organic_only";
  return "ai_only";
}

export function attributionOf(p: Ext, timeframe: string): Attribution | null {
  const c = configOf(p);
  if (!c || !p.profile) return null;
  const days = timeframe === "7d" ? 7 : timeframe === "90d" ? 90 : 30;
  const k = days / 30;
  const now = p.lastRunAt ?? Date.now();
  const rows = [
    { path: "/products/crm", citations: 41, cv: 6, sessions: 612, sv: 14, conv: 28 },
    { path: "/pricing", citations: 18, cv: 4, sessions: 204, sv: -22, conv: 6 },
    { path: "/integrations", citations: 9, cv: 0, sessions: 118, sv: 9, conv: 4 },
    { path: "/blog/crm-buyers-guide", citations: 12, cv: 3, sessions: 86, sv: 5, conv: 2 },
    { path: "/security", citations: 0, cv: 0, sessions: 2, sv: null, conv: 0 },
  ].map((r) => {
    const sessions = Math.round(r.sessions * k);
    const conv = Math.round(r.conv * k);
    return {
      url: `https://${p.rootDomain}${r.path}`,
      citations: Math.round(r.citations * k),
      citation_velocity: Math.round(r.cv * k),
      ai_sessions: sessions,
      session_velocity_pct: sessions >= 30 ? r.sv : null,
      conversions: conv,
      cvr: sessions > 0 ? Math.round((conv / sessions) * 1000) / 1000 : null,
      pattern: pattern(r.citations, r.cv, sessions, sessions >= 30 ? r.sv : null, sessions),
    };
  });
  const sessions = rows.reduce((a, r) => a + r.ai_sessions, 0);
  const conversions = rows.reduce((a, r) => a + r.conversions, 0);
  const share = { chatgpt: 0.4, perplexity: 0.3, gemini: 0.16, claude: 0.09, google_aio: 0.05 };
  return {
    window: { from: isoDay(now - (days - 1) * DAY), to: isoDay(now) },
    n_sessions: sessions,
    totals: { ai_sessions: sessions, ai_sessions_delta_pct: sessions >= 30 ? 18 : null, conversions, conversions_delta_pct: sessions >= 30 ? 12 : null, cvr: sessions ? Math.round((conversions / sessions) * 1000) / 1000 : null, cvr_delta_pt: sessions >= 30 ? 0 : null },
    by_engine: Object.entries(share).map(([engine, s]) => ({ engine, sessions: Math.round(sessions * s) })),
    unattributed_direct: Math.round(310 * k),
    urls: rows,
    gsc: attributionConfig(p).gsc.connected ? { impressions: Math.round(12_400 * k), impressions_delta_pct: 9, surfaces: ["google_aio", "google_ai_mode"] } : null,
  };
}
