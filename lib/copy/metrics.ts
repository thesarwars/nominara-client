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
  concept_gap_corpus:
    "of the cited-passage corpus (the passages the engines cited in measured answers)",
  citation_scope_passage: "cited in the passage naming the competitor",
  citation_scope_outside_passage: "cited elsewhere in the answer",
  passage_precision_note:
    "On {engines}, sources are labelled by where they're cited; the gap still covers the whole answer.",
  milestone_caveat: "Observational; concurrent changes are not controlled for.",
  projected_gain_caveat: "A modeled estimate of embedding proximity, not a ranking guarantee.",
  anti_filler: "Nominara returns phrases, structures and schema — never generated prose. You write the text.",
  attribution_floor:
    "A measured floor. Referrer stripping means some AI traffic is unattributable, and this figure is never extrapolated.",
  attribution_ai_sessions: { label: "AI sessions", definition: "Visits to your site that arrived from an AI engine, counted by the beacon on your pages. A measured count: visits whose referrer was stripped are not in it." },
  attribution_conversions: { label: "Conversions", definition: "The conversion events your page reported inside those AI sessions, in the same window." },
  attribution_cvr: { label: "Conversion rate", definition: "Conversions divided by AI sessions for the page. A page with no AI sessions has no rate, shown as a dash, never as 0%." },
  attribution_citations: { label: "Citations", definition: "How many measured answers cited this page in the window. Counted by Nominara, separate from any visit." },
  attribution_pattern: { label: "Pattern", definition: "How a page's citations and AI sessions relate in this window. A description of the two measurements side by side, not an explanation." },
  attribution_gsc_impressions: { label: "Search Console impressions", definition: "Google's own count of times a link to this page was shown in a Google AI surface. Reported by Google, not measured by Nominara; shown beside our figures and never added to them." },
  tools_not_tracked: "Not tracked — this result is not scored into any project.",
  scheduled_tracking_continues: "Your scheduled tracking is unaffected.",
  no_source_cited: "No source cited",
  finder_detections_only: "These names are detections from one answer. They are not added to your competitor list; adding a competitor is a separate action.",
  aux_tool_patches_free: "Every copy-ready patch is included — 0 credits. The fix is never priced separately from the diagnosis.",
  aux_tool_site_files_included: "Site files are included in the audit, not billed as a separate run.",
  aux_tool_verification_scope: "Domain verification changes which rules can run, never the price. An unverified domain is audited at the same rate, and verifying it later unlocks the excluded rules at no extra charge.",
  aux_tool_verify_unlocks: "Verifying the domain later unlocks these at no extra charge.",
  scan_vs_tracked:
    "A tracked project asks dozens of questions, on a schedule, and keeps the history. A scan asks one question once, and the answer is saved only as a result you can reopen.",
  scheduled_runs_free:
    "Your scheduled runs are already included and cost 0 credits. This one runs immediately, outside that schedule, and updates every metric the same way.",
  data_source_demo: "Demo data — seeded example answers, not measured from a live engine.",
  data_source_mixed: "Mixed — this figure combines live and demo answers.",
  data_source_live: "Live — measured from a real engine capture.",
  blend_includes_demo: "This blend includes demo engines, so it is not a purely measured figure.",
  deep_scan_scope:
    "A deep scan re-runs every prompt on every engine, re-runs the AUX audit, and refreshes every metric — exactly like a scheduled run.",
} as const;

/** Deep-scan refusals and outcomes (NEW-A-9). Each reason has its own remedy; none is a purchase prompt. */
/** Why a blended Visibility Score is withheld: it is never shown without the per-engine scores it blends. A withheld score is not an absent one (that is a dash). */
export const BLEND_WITHHELD_COPY = {
  not_shared: "Shown with the By-engine tab, which isn't part of this report",
  loading: "Loading the engine scores…",
  none: "No engine scores in this period",
  error: "Engine scores couldn't be loaded",
} as const;
export type BlendWithheldReason = keyof typeof BLEND_WITHHELD_COPY;

/**
 * STORY-100: what the report preview says about a figure measured on too few answers. The export carries the same treatment
 * (the API stamps it into the artifact), so the preview must not look more certain than the file will.
 */
export const REPORT_LOW_CONFIDENCE_COPY = "Measured on fewer than 30 answers: shown without a trend, and the export carries the same note.";

export const RUN_COPY = {
  not_capturable:
    "Nothing capturable is in scope: this project has no active prompt on an engine that can capture right now. Nothing was reserved or charged.",
  no_capturable_scope:
    "The server found nothing capturable in scope, so no scan was started. Activate a prompt on a tracked engine, then try again. Nothing was reserved or charged.",
  price_not_agreed:
    "The price for this plan's deep scan has not been agreed yet, so the scan cannot start and nothing was charged. Contact support or your account manager to settle it. More credits will not help.",
  precondition_unknown: "The scan could not start because a precondition was not met. Nothing was reserved or charged.",
  undo_action_was_confirmed: "This scan needed your confirmation, so it cannot be undone. Cancel it from the run status instead.",
  undo_work_started: "Work on this scan has already started, so it cannot be undone. You can cancel it from the run status.",
  undo_window_closed: "The 5-second undo window has closed. You can cancel the scan from the run status.",
  undo_failed: "The undo did not go through. The scan is unchanged.",
  cancel_failed: "The scan could not be cancelled. It is unchanged.",
} as const;

export type MetricKey = Exclude<
  keyof typeof METRIC_COPY,
  | "milestone_caveat"
  | "citation_scope_passage"
  | "citation_scope_outside_passage"
  | "passage_precision_note"
  | "concept_gap_corpus"
  | "projected_gain_caveat"
  | "anti_filler"
  | "attribution_floor"
  | "tools_not_tracked"
  | "scheduled_tracking_continues"
  | "no_source_cited"
  | "finder_detections_only"
  | "aux_tool_patches_free"
  | "aux_tool_site_files_included"
  | "aux_tool_verification_scope"
  | "aux_tool_verify_unlocks"
  | "scan_vs_tracked"
  | "scheduled_runs_free"
  | "deep_scan_scope"
  | "data_source_demo"
  | "data_source_mixed"
  | "data_source_live"
  | "blend_includes_demo"
>;

/** FR-SET-02: permissions are cached, so a role change is stated as a window, not as immediate. */
export const TEAM_COPY = {
  roleChangeWindow: "A role change applies at once to new requests, and within a minute for anyone who already has the app open.",
  roleChangeApplied: "It applies at once to new requests, and within a minute for anyone who already has the app open.",
} as const;

/** STORY-096 / FR-MKT-11: a grant that gives prompt slots says so on the purchase control, whatever sentence the server wrote. */
export const ADDON_COPY = {
  promptSlotGrant: (n: number) => `with its own ${n} prompt ${n === 1 ? "slot" : "slots"}`,
} as const;

/**
 * STORY-077 slice B: the retention behaviour as built. A plan change that shortens retention emails, per project, what will be
 * purged and when; the first purge waits until day 15 after the change. No export and no in-app notice is offered (owner
 * decision 7), so nothing here may promise either.
 */
export const RETENTION_COPY = {
  behaviour:
    "When a plan change shortens retention, we email your billing contact what will be purged from each project and when. The first purge waits until day 15 after the change; until then your previous plan’s windows apply.",
  /** The `507 retention_exceeded` problem, as the client can receive it: one stored answer (GET /results/{id}, /raw, /reparse) older than the plan keeps. */
  exceeded: "This answer is older than your plan keeps raw answers.",
} as const;

/** A plan change, after the operator returns from Stripe's hosted Checkout. The plan changes only on the verified webhook. */
export const CHECKOUT_RETURN_COPY = {
  confirming: "Payment received. Confirming your plan change with billing; this page updates by itself, usually within a minute.",
  landed: "Your plan is updated. The new limits apply now.",
  slow: "Your plan change is still being confirmed by billing. It will appear here once confirmed; nothing more is needed from you.",
  cancel: "Checkout cancelled. Your plan is unchanged and nothing was charged.",
} as const;

/** Credit-pack purchase, after the operator returns from Stripe's hosted Checkout. Credits land only on the verified webhook. */
export const PACK_RETURN_COPY = {
  success: "Payment received. Your credits appear as soon as Stripe confirms the payment, usually within a minute.",
  cancel: "Purchase cancelled. Nothing was charged.",
  refused: "The payment page address could not be verified, so you were not sent there. Nothing was charged.",
} as const;

/**
 * The in-app paid plan change (STORY-184). Every figure that is a price, a limit or a date comes from the server's
 * answer and is passed in; nothing here states one. The plan changes only when billing confirms it.
 */
export const PLAN_CHANGE_COPY = {
  previewing: "Getting your price from billing…",
  upgradeTitle: (plan: string) => `Upgrade to ${plan}`,
  downgradeTitle: (plan: string) => `Downgrade to ${plan}`,
  chargedNow: "Charged now to your card on file",
  proratedNote: "Billing works the amount out for the rest of this period. Nothing is charged until you confirm.",
  creditEstimate: (n: string) => `About ${n} credits are added now. This is an estimate; your credit history shows the real figure.`,
  nextCycle: (n: string) => `${n} credits are included each cycle from the next one.`,
  confirmUpgrade: (amount: string, plan: string) => `Pay ${amount} now and upgrade to ${plan}`,
  confirmDowngrade: (plan: string) => `Schedule downgrade to ${plan}`,
  effectiveOn: (current: string, date: string) => `Takes effect on ${date}, the end of this billing period. Until then you keep ${current}. Nothing is charged now.`,
  effectivePeriodEnd: (current: string) => `Takes effect at the end of this billing period. Until then you keep ${current}. Nothing is charged now.`,
  purchasedKept: "Purchased credits are never clawed back.",
  overHeading: (plan: string) => `Your usage is over what ${plan} allows`,
  overRow: (label: string, current: string, plan: string, limit: string, over: string) => `${label}: ${current} in use, the ${plan} limit is ${limit} (${over} over).`,
  overProjects: (names: string) => `Reduce these first, most recently created first: ${names}`,
  overUnknown: "Your usage is over the limits of that plan, but the figures did not come back.",
  pausedHeading: "Paused at the end of the period",
  /** STORY-077 AC5: the label on a row a downgrade paused, and on one a person paused. */
  pausedByPlanLabel: "paused by plan change",
  pausedByPersonLabel: "paused",
  pausedByPlanExplain: "Paused when your plan changed to one with lower limits. Its data is kept, and it resumes automatically if you upgrade.",
  pausedPromptsIn: (project: string) => `In ${project}.`,
  /** While the project's name is loading, or its lookup failed: the row still says it is one project's prompts. */
  pausedPromptsInOneProject: "In one project.",
  /** A per-project row's subject while its project's name is loading or failed. */
  oneProject: "In one project",
  /** A refused resume (403 entitlement_exceeded), built from `details` (review round 3), never the server's raw message. */
  resumeRefusedPerProject: (limit: string) => `Your plan allows ${limit} active prompts in this project. Pause or archive an active prompt to make room, or upgrade your plan.`,
  resumeRefusedTotal: (limit: string) => `Your plan allows ${limit} active prompts across the workspace. Pause or archive an active prompt in any project to make room, or upgrade your plan.`,
  resumeRefusedUnknown: "Your plan has no room to track another prompt. Pause or archive an active prompt to make room, or upgrade your plan.",
  /** A refused "Mark as priority" (scan.priority_subset_size, per project): only removing a priority frees one (review round 4). */
  priorityRefused: (limit: string) => `Your plan allows ${limit} priority prompts in this project. Remove priority from another prompt first, or upgrade your plan.`,
  pausedProjects: (names: string) => `Paused first, least recently active first: ${names}`,
  /** STORY-077 review round 3: a named project with the prompts the cut-over pauses WITH it (the server's exact count). */
  pausedProjectWithPrompts: (name: string, n: number, shown: string) => `${name} (and its ${shown} ${n === 1 ? "prompt" : "prompts"})`,
  /** The exact number a prompt row pauses (`paused`), on a workspace row and on a per-project row. */
  pausedPromptsCount: (n: number, shown: string) => (n === 1 ? "1 prompt is paused." : `${shown} prompts are paused.`),
  pausedPromptsCountIn: (project: string, n: number, shown: string) => `${project}: ${n === 1 ? "1 prompt is paused." : `${shown} prompts are paused.`}`,
  pausedPromptsNone: "No more prompts are paused for this limit.",
  /** Said only when every figure came back: absence is not zero. */
  pausedPromptsTotal: (n: number, shown: string) => (n === 1 ? "In all, 1 prompt is paused." : `In all, ${shown} prompts are paused.`),
  pausedNote:
    "At the end of this billing period, the projects and prompts above the new limits are paused: the ones you don't choose to keep, or if you don't choose, the least recently active. A paused project's prompts pause with it. They are never deleted and their data is kept; you get an email with the list. They resume automatically if you upgrade again.",
  reduceFirst: "Reduce your usage to the limits above first, then come back. Nothing has been changed.",
  lostHeading: "What you lose on that plan",
  lostFeature: (label: string) => `${label} is no longer included.`,
  lostAddon: (qty: string, kind: string) => `${qty} × ${kind} will be removed.`,
  retention: (label: string, from: string, to: string) => `${label}: ${from} → ${to}.`,
  partialExcess: "We couldn’t load the usage figures needed for this downgrade, so it can’t be confirmed yet.",
  partialQuote: "We couldn’t get a price from billing, so this upgrade can’t be confirmed yet.",
  retry: "Try again",
  newPrice: "Get a new price",
  openPortal: "Open billing portal",
  cancel: "Cancel",
  done: "Done",
  success: "Change requested. It applies once billing confirms it.",
  confirming: "Change requested. Confirming with billing…",
  landedDowngrade: (plan: string, date: string) => `Your downgrade to ${plan} is scheduled${date ? ` for ${date}` : ""}.`,
  checking: "Checking your billing…",
  checkFailed: "We couldn’t check your billing, so plan changes are unavailable right now.",
  cancelInPortal: "Cancel in billing portal",
  cancelScheduled: "Cancel scheduled change",
  bannerDowngrade: (plan: string, date: string | null) => (date ? `Changes to ${plan} on ${date}` : `Changes to ${plan} at the end of this billing period`),
  bannerDowngradeNote: "Nothing changes until then, and you can cancel it first.",
  /** STORY-077 D2: opens the keep choice from the pending-downgrade banner. */
  chooseKeep: "Choose what to keep",
  bannerUpgrade: (plan: string) => `Upgrade to ${plan} is being confirmed by billing. This page checks again by itself for a few minutes.`,
  blockedPending: "Not available while a plan change is scheduled. Cancel the scheduled change first.",
  blockedCancelling: "Your subscription is set to cancel at the end of the period. Resume it in the billing portal before changing plan.",
  noBillingAccess: "You don’t have access to this workspace’s billing details, so plan changes are unavailable.",
  cancelledToast: "Scheduled change cancelled",
  footnote: "Downgrades take effect at the end of your billing period, and are refused while your usage is over the new plan’s limits. Purchased credits are never clawed back. USD only.",
  /** One plain sentence per refusal; the server's `details.reason` picks it. */
  refusals: {
    past_due: "Update your payment method first. Your subscription has an unpaid invoice, so the plan can’t change until it is paid.",
    cancellation_pending: "Your subscription is set to cancel at the end of the period. Resume it in the billing portal to change plan.",
    plan_change_pending: "A plan change is already pending. Cancel it first, then choose again.",
    change_scheduled: "A billing change is already scheduled on this subscription. Wait for it to apply, then try again.",
    plan_change_unresolved: "A plan change is being confirmed by billing. If this persists, contact support.",
    quote_changed: "The price changed while you were looking. Nothing was charged.",
    payment_failed: "Your card was declined or needs verification, so nothing was charged. Update your card in the billing portal and try again.",
    cancel_in_portal: "Moving to Free is a cancellation. Cancel at period end in the billing portal.",
    rate_limited: "Too many plan changes. Try again later.",
    forbidden: "Only an owner or admin can change the plan.",
    already_effective: "That change has already taken effect, so there is nothing left to cancel. Your plan is being refreshed.",
    not_pending: "There is no scheduled change any more. The page is being refreshed.",
  },
} as const;

/** STORY-077 D2: the keep choice for a pending downgrade (contracts/billing/downgrade-keep.schema.ts). */
export const KEEP_COPY = {
  title: "Choose what to keep",
  loading: "Loading your projects and prompts…",
  intro: (plan: string, date: string | null) =>
    `${date ? `On ${date}` : "At the end of this billing period"} your workspace moves to ${plan}. Choose the projects and prompts that keep tracking. Everything you don’t choose is paused, unless the new plan still has room, which is filled with your most recently active projects and prompts. Nothing is deleted, and paused items resume automatically if you upgrade.`,
  defaultNote: "Showing the default: if you don’t choose, the most recently active projects and prompts are kept.",
  choiceNote: (date: string | null) => `Showing your saved choice${date ? ` from ${date}` : ""}. Anything you create after saving is paused unless there is room.`,
  projectsCount: (n: number, limit: number | null) => (limit === null ? `${n} ${n === 1 ? "project" : "projects"} (no limit)` : `${n} of ${limit} ${limit === 1 ? "project" : "projects"}`),
  promptsCount: (n: number, limit: number | null) => (limit === null ? `${n} ${n === 1 ? "prompt" : "prompts"} (no limit)` : `${n} of ${limit} ${limit === 1 ? "prompt" : "prompts"}`),
  perProject: (limit: number | null) => (limit === null ? "" : `Up to ${limit} per project.`),
  pausedByPlan: "paused by an earlier plan change",
  neverActive: "no capture yet",
  lastActive: (date: string) => `last active ${date}`,
  noPrompts: "No prompts to keep in this project.",
  noProjects: "No projects are tracking that could be kept. Archived projects and projects you paused stay as they are.",
  /** STORY-077, owner decision 2026-10-23: archived and person-paused projects use no slot; leaving that state needs one. */
  noSlotNote: "Archived and paused projects don’t use a project slot, and resuming one later needs a free slot.",
  /** Review round 2: the ticked choice (a saved one, after the limits fell) is over a limit; Save stays off until it fits. */
  overLimit: "This choice doesn’t fit the plan you’re moving to any more. Untick some to save:",
  overProjects: (n: number, limit: number) => `${n} projects are ticked; the plan keeps ${limit}.`,
  overTotal: (n: number, limit: number) => `${n} prompts are ticked; the plan keeps ${limit} in all.`,
  overPerProject: (project: string, n: number, limit: number) => `${project} has ${n} prompts ticked; the plan keeps ${limit} per project.`,
  reset: "Reset to default",
  save: "Save choice",
  cancel: "Cancel",
  saved: "Your choice is saved. It applies when the downgrade takes effect.",
  notPending: "No downgrade is scheduled any more, so there is nothing to choose.",
  doesNotFit: "That choice doesn’t fit the plan you’re moving to. Untick some projects or prompts and save again.",
  failed: "We couldn’t save your choice. Try again.",
  loadFailed: "We couldn’t load your projects and prompts. Try again.",
  retry: "Try again",
} as const;

/** STORY-066 AC5/AC12: the Growth Map's annotation notes, beside the rules the chart draws (NFR-ANL-05: never causal). */
export const GROWTH_MAP_COPY = {
  cadenceChange: (from: string, to: string, date: string) =>
    `Capture cadence changed from ${from} to ${to} on ${date}. More or fewer points from here is a change in how often we measure, not a trend.`,
  scoringVersionChange: (from: string, to: string, date: string) =>
    `Scoring version changed from ${from} to ${to} on ${date}. Values either side of the line were scored by different versions.`,
} as const;

/** Goal panel copy (STORY-094). A goal's `cells` counts planned prompt × engine cells, each settling as one stored answer (answer_captures) — the UI's existing word for a cell is "answers". */
export const GOAL_COPY = {
  basedOn: (baseline: number, now: number) => ` · based on ${baseline} answers at baseline and ${now} now`,
} as const;

/** FR-PA-07 / edge-cases-and-slos §Stability score: below 0.5 a prompt is unstable in the UI. One constant for the matrix row, its filter and the drawer. */
export const UNSTABLE_STABILITY_BELOW = 0.5;

/** The result document carries this flag when the stored highlight offsets belong to an out-of-date normalizer and the API withholds them. */
export const HIGHLIGHTS_WITHHELD_FLAG = "highlights_withheld_normalizer_stale";
export const HIGHLIGHTS_WITHHELD_COPY = "Highlights are unavailable until this answer is re-processed.";

/** STORY-091 AC (s18): the unstable-prompt wording, shared by the matrix row and the Live Answer drawer. The observed spread is not exposed by the API yet, so only the score is quoted. */
export const UNSTABLE_PROMPT_COPY = {
  rowLabel: "unstable — the engine’s answers vary",
  rowTitle: "The engine gives different answers to the same question between samples. That is engine behaviour, not a Nominara error.",
  drawerLead: "Unstable prompt.",
  drawerBody: (stability: string) =>
    ` This engine gives different answers to the same question (stability ${stability}, where 1.00 is the same answer every time). That is the engine varying, not a Nominara error.`,
} as const;

/**
 * STORY-116: every sentence the Attribution section shows that is not a metric definition. `floor` is rendered by the shared
 * MeasuredFloor frame around every figure, so it cannot be left off. Wording is correlation only (NFR-ANL-05) and never
 * scales a count (NFR-ANL-09); tests/story-116-ui.test.tsx and the lint rule on components/attribution enforce both.
 */
export const ATTRIBUTION_COPY = {
  floor: METRIC_COPY.attribution_floor,
  exportCarries: "The export carries the measured-floor note and the methodology footer, stamped into the file when it is made.",
  threeSignals: "Three independent measurements, side by side: how often answers cite a page, the visits our beacon counted from AI engines, and what Google reports for its own surfaces. None of them answers alone whether visibility produced traffic.",
  substitution: "Citations rose while AI-referred sessions fell on this page. The two moved together; this is an observation, and other explanations cannot be ruled out.",
  impressions: "Search Console impressions are Google's figure for its own AI surfaces: impressions only, not visits, and not part of our citation or session counts.",
  insufficient: "Needs at least 30 AI sessions and one citation in this window before a pattern can be stated.",
  frontier: (from: string, computedAt: string) => `Data from ${from}, computed ${computedAt}. Today is not included: the source lags, so a comparison with the latest days understates them.`,
  neverComputed: "The report has not been computed yet. It appears after the first daily roll-up that has data.",
  empty: "No pages with AI-referred sessions or citations in this window. Once the beacon receives visits or tracked answers cite a page, it is listed here.",
  noEvents: "No event has arrived yet. This panel turns live on the first visit from an AI engine.",
  stale: (last: string) => `Stale: no event for over 24 hours, last event ${last}. Check the snippet is still on your pages.`,
  optional: "Optional. Nothing else in Nominara depends on it.",
  totalsAiHeading: "AI-referred sessions",
  totalsUnattributedHeading: "Unattributed sessions",
  unattributedNote: "Sessions whose referrer was stripped. Shown beside the AI figures and not added to the AI figures: we cannot tell whether any came from an AI engine.",
  neverReceived: "No visit has been counted yet, so there are no session figures for this window. A dash means no measurement, not zero visits.",
  partlyCovered: (from: string) => `The beacon began counting on ${from}, so it covers only part of this window. The counts are real but cover fewer days, and no change against the prior window is stated.`,
  stopped: (to: string) => `The beacon stopped: its last counted visit was on ${to}. Nothing after that date is counted, so later days read lower than they were.`,
  noPrior: "no prior comparison",
} as const;

/** STORY-115 (decision 84): Search Console wording. Classic report only; AI-surface impressions are unknown, never zero. */
export const GSC_COPY = {
  readOnly: "Read-only access through Google sign-in. Nominara never asks for permission to change anything in Search Console.",
  free: "Free",
  aiSurfaceUnknown:
    "AI-surface impressions are unknown for now, not zero. Nominara reads Google's classic Search Console report only; the AI-surface report is not available yet, so a dash means no figure, not no impressions.",
  notConnected: "Search Console is not connected for this project, so there are no impressions or search queries to show beside the citations.",
  similar: "similar match, not exact",
  lowConfidence: "low-confidence match",
  noMatch: "no similar tracked prompt",
  noPages: "No pages with citations or sessions in this window.",
  noQueries: "No search queries synced in this window.",
  queriesNote: "These are searches people typed into Google. They are not questions asked of an answer engine.",
  confidence: (pct: number) => `${pct}% similarity`,
  health: {
    unknown: "waiting for the first sync",
    healthy: "healthy",
    degraded: "degraded: Google limited the last pull, so figures may lag",
    unauthorized: "access was refused by Google: reconnect to resume syncing",
    revoked: "revoked: syncing has stopped and synced history is kept",
  },
  outcome: {
    connected: "Search Console is connected. Figures appear after the first sync.",
    refused: "Google sign-in wasn't completed, so nothing was connected. Start again from the project below.",
    unavailable: "Search Console couldn't be reached to finish connecting. Nothing was connected; try again shortly.",
  },
} as const;

/** Per-project engine settings (PUT /v1/projects/{id}/engines). The saved overrides and the effective set are read back before any save. */
export const ENGINE_COPY = {
  notShown: "Engines you leave as is are not changed; a disabled engine stops being captured, and a weight changes how much that engine counts in the blended score.",
  savedOverride: "saved override",
  isDefault: "default",
  weightRange: "weight must be above 0 and at most 5.",
  samplesRange: "samples must be a whole number from 1 to 5.",
} as const;

/** Deleting a workspace (decision 83a): billing ends at the close of the paid period, with no refund. */
export const WORKSPACE_DELETE_COPY = {
  billing: "Billing ends at the close of the current paid period, with no refund for the time left in it.",
  grace: "Everything is removed after a 30-day grace period unless support is contacted before then.",
} as const;

/** STORY-176 (decisions 91, 93): what the category benchmark is, and the privacy bands it is published under. */
export const BENCHMARK_COPY = {
  title: "Category benchmark",
  how: "Compared with projects in the same category across 20+ workspaces. Percentiles are rounded to whole numbers, and sources are listed most-cited first without figures, so no single workspace can be read back out of them.",
  emptyTitle: "No category benchmark yet",
  emptyNoCategory: "Choose a category to compare this project with its peers.",
  emptyTooFew: "A benchmark is published only when 20+ workspaces in the category contribute. Until then nothing is shown, rather than a zero.",
  sources: "Top source domains, most-cited first",
} as const;

/**
 * STORY-189 / STORY-176 (owner decisions 91, 93): what a project's business category is for and when a change shows. Category membership counts in
 * the benchmarks only at the nightly update, and a project's membership moves at most once in 7 days.
 */
export const CATEGORY_COPY = {
  purpose: "The category decides which projects yours is compared with in category benchmarks.",
  changeTiming: "A change takes effect in the benchmarks at the next nightly update, and a project’s category moves in the benchmarks at most once in 7 days.",
  needsConfirmation: "Needs confirmation",
  needsConfirmationWhy: "We were not sure enough of this category to apply it. Until you confirm it, this project has no category benchmark.",
  none: "No category yet",
} as const;

/**
 * STORY-096 AC15 (owner decisions 100(e), 100(i)): the free tier's two daily action caps. They are quotas that reset at a fixed UTC time,
 * not credits: buying credits does not lift them. A paid tier has no cap (`cap: null`), and then nothing is shown rather than "unlimited 0".
 */
export const DAILY_CAP_COPY = {
  title: "Daily limits",
  lookups: "Visibility lookups today",
  nlpParses: "Command bar questions today",
  notLifted: "Daily limits are separate from credits: buying credits does not lift them. Scheduled tracking is unaffected.",
  resets: "Resets at",
} as const;

/**
 * STORY-096 AC1/AC3 (owner decision 100(h)): the pending retention purge. Counts are as computed when the page loads, and the previous plan's
 * windows apply until the date, so nothing here says data "was lost": nothing is purged before it.
 */
export const RETENTION_PURGE_COPY = {
  pending: (date: string) => `Your retention is being shortened. Older data is kept until ${date}; after that it is purged.`,
  noList: "Only owners and admins can see the per-project list of what will be purged.",
  listTitle: "What will be purged",
  asOf: "Counts are as of now and can change before that date.",
  nothing: "Nothing is currently scheduled to be purged.",
  unlimitedBefore: "no limit",
  sections: {
    raw: { title: "Raw answers", unit: (n: number) => (n === 1 ? "capture" : "captures") },
    rollups: { title: "Daily rollups", unit: (n: number) => (n === 1 ? "day of rollups" : "days of rollups") },
    attribution: { title: "Attribution data", unit: (n: number) => (n === 1 ? "day of attribution data" : "days of attribution data") },
  },
} as const;

/**
 * STORY-185 (owner decisions 100(c), 100(j)): the retention export. One zip, a folder per project, free (0 credits), valid until the deferral ends
 * (at most 14 days); the file is deleted when the link expires. A superseded export is NOT complete: the window changed after it was built.
 */
export const RETENTION_EXPORT_COPY = {
  title: "Export before the purge",
  intro: "Download everything that will be purged: one zip with a folder per project (raw answers, daily rollups, attribution). We email the requester when it is ready.",
  free: "Free · 0 credits",
  request: "Request export",
  requestAgain: "Request a new export",
  unavailable: "An export is available only while a retention purge is pending.",
  preparing: "We’re building your export. This page updates by itself, and we email the requester when it is ready.",
  ready: (until: string) => `Ready. The download link is valid until ${until}, then the file is deleted.`,
  download: "Download export",
  incomplete: "This export does not cover everything that will be purged: some raw answers could not be read. Request a new one to try again.",
  expired: (at: string) => `This export expired on ${at} and its file was deleted. Request a new one while the purge is still pending.`,
  superseded: "Your retention window changed after this export was built, so it no longer covers what will be purged. Request a new one; this file is not offered for download.",
  failed: {
    zip_limit: "Your data is too large to export as one file. Contact support and we will export it in parts.",
    deferral_ended: "The purge date passed before the export finished, so it was not built.",
    other: "The export could not be built. Nothing was charged. Request a new one.",
  },
  stepUpFailed: "We couldn’t confirm it’s you. Try again.",
  requestFailed: "We couldn’t request the export. Nothing was started; try again.",
  notAvailableNow: "There is no pending purge to export for any more.",
  status: { requested: "Requested", building: "Building", ready: "Ready", failed: "Failed", expired: "Expired", superseded: "Out of date" },
  coverage: { raw: "raw answers", rollups: "rollup days", attribution: "attribution days", unreadable: (n: number) => `${n} could not be read` },
} as const;

/**
 * STORY-077 R2 (owner decision 100(f)): past the plan's raw retention, `GET /results/{id}` answers 200 with the facts and a short excerpt but
 * no answer text (`raw_expired: true`, `char_count` 0 meaning "not available", never "an empty answer"). The facts are kept; only the text is gone.
 */
export const RAW_EXPIRED_COPY = {
  note: "The answer text expired under your plan’s retention. The mentions, citations and metrics below are kept; only the text is gone.",
  excerptLabel: "Kept excerpt",
  noExcerpt: "No excerpt was kept for this answer.",
  noHighlights: "Highlights are not shown: they point into text that is no longer stored.",
  unavailable: "Not available: the answer text expired under your plan’s retention.",
  characters: "answer text expired",
} as const;

/**
 * STORY-095 AC23: the full audit fetches each page raw and rendered. The difference between the two counts is shown as a labelled figure, so a reader sees
 * how much only rendering reached instead of one verdict. It compares fetch counts, which is all the stored result carries: it names no page and says nothing about content.
 */
export const AUX_RAW_VS_RENDERED_COPY = {
  label: "Raw versus rendered fetch",
  raw: "Raw fetch",
  rendered: "Rendered fetch",
  difference: "Difference",
  same: "Rendering reached the same pages as the raw fetch.",
  more: (n: number) => `Rendering reached ${n} more ${n === 1 ? "page" : "pages"} than the raw fetch.`,
  fewer: (n: number) => `Rendering reached ${n} fewer ${n === 1 ? "page" : "pages"} than the raw fetch.`,
} as const;

/**
 * The report preview's states for a SELECTED section (NFR-UI-05). "No data" is absence, never a zero: the empty state shows no figure of its own, and it names the one
 * thing the operator can do about it (the section is a checkbox). A failed read is a different statement from "no data", so it has its own line and a retry.
 */
export const REPORT_PREVIEW_COPY = {
  unselect: "Untick it to leave it out of the export.",
  empty: {
    overview: "No data: nothing has been measured for this window yet.",
    growth_map: "No data: there is no trend for this window yet.",
    matrix: "No data: no prompt has been answered in this window yet.",
    sources: "No data: no domain was cited in this window.",
    tasks: "No data: there are no open tasks to list.",
    aux: "No data: this project has no AUX audit yet.",
    competitors: "No data: there are no tracked competitors.",
  },
  failed: (label: string) => `${label} could not be loaded. Nothing is shown for it rather than an empty figure.`,
  noPreview: (label: string) => `${label} is not previewed here.`,
} as const;

/**
 * STORY-091 AC13: Search Console queries offered as prompt candidates. The figures are Google's own impressions and clicks for a classic search query: they say nothing
 * about how often an answer engine was asked, and no estimated AI prompt volume is shown anywhere (nobody can measure it).
 */
export const GSC_CANDIDATES_COPY = {
  heading: "Real Google queries",
  intro: "Queries people typed into Google, from your Search Console. They are candidates for prompts, labelled “real Google query”, never estimated AI prompt volume.",
  measure: "Impressions and clicks are Google Search figures: they are not how often an AI assistant was asked.",
  addedPrompt: "Added as a manual prompt.",
  alreadyPrompt: "Already a prompt.",
  noSlot: "No free prompt slot: archive a prompt, add a project or upgrade first.",
  noPermission: "You do not have permission to add prompts.",
  empty: "No queries to offer yet. Search Console reports with a lag, and a new connection needs its first sync.",
  notConnected: "Search Console is not connected for this project.",
  access: { unauthorized: "Search Console access was refused. Reconnect to see new queries.", revoked: "Search Console access was revoked. Reconnect to see new queries." },
} as const;

/** STORY-091 AC5: where the brand sits in an answer (the contract's `position_class`), in plain words. One source for the matrix cell, its filter and the drawer. */
export const POSITION_CLASS_WORD = { recommendation: "recommendation clause", ranked: "ranked", neutral_list: "neutral list", also_consider: "also consider", caveat: "caveat" } as const;
export const POSITION_CLASSES = ["recommendation", "ranked", "neutral_list", "also_consider", "caveat"] as const;
/** The parse flag that tells an engine's refusal from any other absence (STORY-091): a measured absence, said in its own words. */
export const REFUSED_FLAG = "engine_refused_to_answer";
