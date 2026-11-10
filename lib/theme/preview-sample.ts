/**
 * STORY-097: the sample figures the theme editor's preview renders the real portal tree with. They are NOT anyone's measurements and the
 * preview says so on its face ("Sample figures"): their only job is to give every portal surface something to draw in the pending theme.
 * Reads only, and every function resolves locally: a preview never reaches the portal API, never needs a share session.
 */
import type { ApiResult, PortalGrowthMap, PortalMatrix, PortalOverview, PortalSources, PortalTasks } from "@/lib/api/contract";
import type { PortalReads } from "@/components/portal/portal-reads";
import type { PortalThemeProps } from "@/components/portal/PortalFrame";

export const PREVIEW_SCOPE = "theme-preview";
const SAMPLE_PROJECT = "00000000-0000-4000-8000-000000000001";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;

const ENGINES = [
  { engine_key: "chatgpt", data_source: "demo" as const, visibility_score: 48, presence_rate: 0.52, share_of_voice: 0.21 },
  { engine_key: "gemini", data_source: "demo" as const, visibility_score: 41, presence_rate: 0.44, share_of_voice: 0.18 },
  { engine_key: "perplexity", data_source: "demo" as const, visibility_score: 36, presence_rate: 0.39, share_of_voice: 0.15 },
];

export function sampleOverview(theme: PortalThemeProps & { theme_id: string; name: string; is_default: boolean; font_family: string }, agency: string): PortalOverview {
  return {
    agency,
    theme,
    label: "Theme preview",
    tabs: ["overview", "growth_map", "matrix", "sources", "tasks"],
    hide_competitors: false,
    hide_costs: false,
    timeframe: "30d",
    timeframe_locked: true,
    projects: [
      {
        id: SAMPLE_PROJECT,
        name: "Example client",
        visibility: 42,
        delta: 3.1,
        confidence: "high",
        sentiment: 64,
        citations: 128,
        footer: {
          data_through: null,
          engines: ENGINES.map((e) => e.engine_key),
          engine_data_sources: ENGINES.map((e) => ({ engine_key: e.engine_key, data_source: "demo" as const })),
          timeframe: "30d",
          sample_size: 240,
          live_capture_ratio: null,
          scoring_version: "v1",
          weight_overrides: null,
          note: "Sample figures for the theme preview; not a measurement.",
        },
      },
    ],
  } as PortalOverview;
}

const GROWTH = {
  granularity: "day",
  timeframe: { from: "2026-01-01", to: "2026-01-30", timezone: "UTC" },
  series: [
    {
      series_id: "brand",
      label: "Example client",
      entity_type: "brand",
      color_role: "primary",
      points: [36, 38, 37, 40, 41, 43, 42].map((v, i) => ({ d: `2026-01-0${i + 1}`, visibility_score: v, sov: null, live_ratio: null })),
    },
  ],
  milestones: [{ milestone_id: "m1", occurred_at: "2026-01-04T00:00:00Z", kind: "content", title: "Sample milestone", detail: null, severity: "info", source: null, affected_engines: [], measured_impact: null, visible_in_portal: true }],
  annotations: { data_gaps: [], cadence_changes: [], scoring_version_changes: [] },
} as unknown as PortalGrowthMap;

const TASKS: PortalTasks = {
  completed: [{ title: "Sample: add FAQ markup to the pricing page", completed_at: "2026-01-05T00:00:00Z", measured: null }],
  open: [{ title: "Sample: refresh the comparison page", severity: "medium", status: "todo" }],
};

const SOURCES: PortalSources = {
  window: { from: "2026-01-01", to: "2026-01-30" },
  source_coverage: 60,
  domains: [{ domain: "example.org", influence: 0.31, citations: 42, prompts: 11, source_class: "news_media", brand_present: true, verified_at: "2026-01-20T00:00:00Z", gap_severity: null, top_urls: [], competitors_present: [] }],
};

/** The preview's reads: the same shapes the portal serves, from the constants above. */
export const SAMPLE_READS: PortalReads = {
  scope: PREVIEW_SCOPE,
  growthMap: async () => ok(GROWTH),
  matrix: async () => ok({ engines: ENGINES } as PortalMatrix),
  sources: async () => ok(SOURCES),
  tasks: async () => ok(TASKS),
};
