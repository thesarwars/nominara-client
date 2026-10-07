/**
 * METRIC_COPY — the single source for every metric label, definition and caveat (ui-ux §5,
 * FR-ANL-01). The UI, PDF exports and API docs read this module; a component must never repeat a
 * definition as a string literal. A test forbids causal wording here (NFR-ANL-05).
 */
export const METRIC_COPY = {
  visibility_score: {
    label: "Visibility Score",
    definition:
      "A 0–100 composite of presence rate, share of voice, owned-citation share, and sentiment quality across the selected engines and timeframe.",
    method_url: "/methodology#visibility-score",
  },
  share_of_voice: {
    label: "Share of Voice",
    definition:
      "The brand's prominence as a share of every entity detected in the answer, including untracked ones. Absent cells count as zero.",
  },
  category_share: {
    label: "Category Share",
    definition:
      "The brand's share of voice among the tracked entity set only. Distinct from Share of Voice, which includes untracked entities.",
  },
  presence: {
    label: "Presence",
    definition: "The share of measured answers that name the brand.",
  },
  sentiment: {
    label: "Sentiment",
    definition:
      "How favourably answers describe the brand, 0–100, weighted by how prominent each mention is. 70 and above is Positive, 45–69 Neutral, below 45 Negative.",
  },
  citations: {
    label: "Citations",
    definition:
      "Sources cited in measured answers, and how many of them are domains you own. Owned-citation share weights earlier citation slots more.",
  },
  rendering_quality: {
    label: "Rendering Quality",
    definition:
      "Whether answers recommend the brand with its commercial attributes, such as price and rating, or only name it. 0–100, over engines that can render attributes.",
  },
  confidence: {
    label: "Confidence",
    definition:
      "How many measured answers stand behind the number: low under 30, medium 30–119, high 120 and over. Trend arrows are hidden at low confidence.",
  },
  aux_score: {
    label: "AUX Score",
    definition: "Whether AI agents can fetch, render and understand your site, 0–100. Capped at 72 while a crawler-access finding is critical.",
  },
  source_coverage: {
    label: "Source Coverage",
    definition: "Whether you are present on the domains that feed answers in your category, 0–100.",
  },
  milestone_caveat: "Observational; concurrent changes are not controlled for.",
  projected_gain_caveat: "A modeled estimate of embedding proximity, not a ranking guarantee.",
  anti_filler: "Nominara returns phrases, structures and schema — never generated prose. You write the text.",
  attribution_floor:
    "A measured floor. Referrer stripping means some AI traffic is unattributable, and this figure is never extrapolated.",
  tools_not_tracked: "Not tracked — this result is not scored into any project.",
  scheduled_tracking_continues: "Your scheduled tracking is unaffected.",
  scheduled_runs_free:
    "Your scheduled runs are already included and cost 0 credits. This one runs immediately, outside that schedule, and updates every metric the same way.",
  data_source_demo: "Demo data — seeded example answers, not measured from a live engine.",
  data_source_mixed: "Mixed — this figure combines live and demo answers.",
  data_source_live: "Live — measured from a real engine capture.",
  blend_includes_demo: "This blend includes demo engines, so it is not a purely measured figure.",
  deep_scan_scope:
    "A deep scan re-runs every prompt on every engine, re-runs the AUX audit, and refreshes every metric — exactly like a scheduled run.",
} as const;

export type MetricKey = Exclude<
  keyof typeof METRIC_COPY,
  | "milestone_caveat"
  | "projected_gain_caveat"
  | "anti_filler"
  | "attribution_floor"
  | "tools_not_tracked"
  | "scheduled_tracking_continues"
  | "scheduled_runs_free"
  | "deep_scan_scope"
  | "data_source_demo"
  | "data_source_mixed"
  | "data_source_live"
  | "blend_includes_demo"
>;
