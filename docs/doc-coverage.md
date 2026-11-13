# Requirement coverage

Status of every requirement for the screens in scope. ✓ done · ◐ partial (reason given) · — not in scope.
Source: page-inventory.md §1–§5, ui-ux-guidelines.md, plans-and-entitlements.md.

## Global shell (ui-ux §1–§3)

| Requirement | Status | Where |
|---|---|---|
| Sidebar 248 px; 64 px rail below 1280 px; drawer below 900 px; never re-scopes | ✓ | `components/shell/AppShell.tsx`, `Sidebar.tsx` |
| Project list with live score and 6-point micro-sparkline, user sort | ✓ | `Sidebar.tsx` |
| Zero-project plan hides Projects and Action Items | ✓ | `Sidebar.tsx` |
| Top bar: ⌘K, credit chip (amber < 25 %, red < 10 %, → wallet), bell with unread count, connection pip, support banner | ✓ | `TopBar.tsx` |
| Project section bar only under `/p/{project}/*`, nine sections in fixed order | ✓ | `components/project/ProjectChrome.tsx` |
| Filter bar applies to every section, persists per project, mirrored to the URL (URL wins on load) | ✓ | `useProject.ts`, `lib/stores/useFilterStore.ts` |
| useWorkspaceStore / useFilterStore (Zustand); TanStack Query with the staleTime table | ✓ | `lib/stores`, `lib/query/keys.ts` |
| Every realtime event → precise invalidation keys | ✓ | `lib/query/realtime-map.ts` |
| Workspace switch: full cache reset, socket re-subscribes | ✓ | `useShell.ts#useSwitchWorkspace`, `RealtimeBridge.tsx` |
| NFR-UI-01 WCAG 2.2 AA, keyboard, focus rings, reduced motion | ◐ | Tokens meet the documented ratios; focus rings and reduced motion are global. No automated axe audit yet. |
| NFR-UI-02 never colour alone | ✓ | `SentimentPill`, `StatusPill`, severity chips |
| NFR-UI-03 table equivalent for charts | ✓ | Growth Map table; sparklines carry a text alternative |
| NFR-UI-04 LCP / INP / CLS budgets | ◐ | One payload per chart and skeletons sized to layout; not measured yet |
| NFR-UI-05 loading, empty, partial, error states | ✓ | every async surface |
| NFR-UI-06 locale numbers; workspace timezone with UTC tooltip | ✓ | `lib/format.ts`, `title` on timestamps |
| NFR-UI-07 no trend arrow at low confidence | ✓ | `components/metrics#Delta` (tested) |
| NFR-UI-08 cost on every credit control; free says "free" | ✓ | deep scan, tools, command bar (tested) |
| NFR-UI-09 credit chip from headers and events, never polled | ✓ | `useWalletSink`, `realtime-map.ts` |
| NFR-UI-10 gates disabled with reason and plan | ✓ | `EntitlementGate`, section tabs, new-project tile, command bar |

## Onboarding (page-inventory §2)

| Requirement | Status | Notes |
|---|---|---|
| Step 1: passkey primary, OAuth row, email OTP fallback, SSO by slug; passkey first when supported; new user to step 2 in ≤ 2 interactions via OAuth | ✓ | SSO endpoint pending (api-gaps) |
| Step 2: three single-select questions; agency → white-label nav; technical → AUX landing tab; comms → sentiment alerts; skip → mixed defaults | ◐ | Sentiment alerts are saved with the persona; no alerts settings screen yet. "Volume" is asked as brands tracked (the spec names the question only). |
| Step 3 / FR-ONB-03: name, slug, one-way region with warning, invites with roles (pending), plan; zero-project plan skips step 4 → Tools | ✓ | EU region needs Business (residency entitlement); slug not accepted by the API yet |
| Step 4 / FR-ONB-04: URL, name, competitors to the cap, passes sized to remaining slots with arithmetic; non-blocking fingerprint on blur; verticals pre-checked; CMS "connect later"; never ends in an entitlement error | ✓ | fingerprint endpoint undocumented (api-gaps #5) |
| Step 5 / FR-ONB-05: live progress from `run.progress`; guided tour of scorecards, Growth Map, first task; all-engines-degraded says so with retry | ◐ | retry re-checks status (api-gaps #6) |

## Command Center (page-inventory §3)

| ID | Status | Notes |
|---|---|---|
| FR-DASH-01 one summary request | ✓ | pending endpoint |
| FR-DASH-02 sparklines from the payload | ✓ | |
| FR-DASH-03 sort / engines / timeframe persisted and in the URL | ✓ | e2e tested |
| FR-DASH-04 scoped manager | ✓ | enforced by the API; the UI renders what it receives |
| FR-DASH-05 health strip thresholds, once per cycle; depleted says tracking continues | ✓ | |
| FR-DASH-06 empty state: one primary action + start from a Visibility Scan | ✓ | |
| FR-DASH-07 zero-project plan: tools-first layout, `/tools` becomes home | ✓ | |
| FR-DASH-08 tools strip with cost on every tile, "free" stated | ✓ | tested |
| FR-CMD-01 ⌘K from anywhere | ✓ | capture-phase listener |
| FR-CMD-02 local-first parse | ◐ | grammar + trigram matching; the 200-query CI corpus is not set up |
| FR-CMD-03 Actions / Navigate / Recent, arrows, Enter, ⌥Enter | ✓ | |
| FR-CMD-04 mutating actions need a second explicit confirmation | ✓ | Enter on the confirm step does nothing |
| FR-CMD-05 disabled with reason, not hidden | ✓ | tested |
| FR-CMD-06 bar closes, toast with status link, notification on completion | ✓ | |
| FR-CMD-07 resolution and cost label | ✓ | |
| FR-CST-01 … 05 cost modal, price echo, 409 re-render, purchase step, live/cached disclosure | ✓ | undo applies below thresholds |

## Project navigation (page-inventory §4)

| ID | Status | Notes |
|---|---|---|
| FR-NAV-01 filters apply everywhere, per project, in the URL | ✓ | |
| FR-NAV-02 sections not in the plan disabled with the tier | ◐ | The docs don't map sections to entitlements. Used: Attribution → `integrations.gsc`, Reports → `share_links.enabled`. |
| FR-NAV-03 status pip tracking / discovering / paused / degraded, names engines, links to run detail | ◐ | links to the run when one is known, else the schedule |

## Overview (page-inventory §5)

| ID | Status | Notes |
|---|---|---|
| FR-OVW-01 per-engine primary, blend beside, cadence from the scheduler field | ✓ | |
| FR-OVW-02 five cards with deltas suppressed below n = 30 | ✓ | |
| FR-OVW-03 filter bar: timeframes, engines with health, topics | ◐ | 24 h and custom disabled (API serves 7/30/90) |
| FR-OVW-04 Top three levers, or what the analysis needs | ✓ | pending endpoint |
| FR-OVW-05 Growth Map: brand, competitors, median, pins, gaps as gaps | ✓ | version-boundary marker needs data (api-gaps #8) |
| FR-OVW-06 every label opens its definition | ✓ | `METRIC_COPY` |
| FR-OVW-07 last scan per engine, next runs "included, 0 credits", one deep-scan control with the flat price; shortfall disables | ✓ | |
| FR-OVW-08 manual scan updates every metric like a scheduled run | — | backend behaviour; the UI invalidates every Overview payload on `run.completed` |

## Prompts (page-inventory §6)

| ID | Status | Notes |
|---|---|---|
| FR-PA-01a matrix: one row per prompt, one column per selected engine; rank, share of voice, sentiment glyph, cache state | ✓ | `GET /projects/{id}/matrix` (contract) |
| FR-PA-02a automatic topic clusters with per-topic performance; labels editable, no manual tags | ✓ | rename via pending `PATCH /topics/{id}` |
| FR-PA-03a active/cap and archived count; Generate priced on the control, rejected prompts not charged; Add manually free; three paths at the cap | ✓ | activation price from `prompts.credits_per_generated` (see api-gaps #3) |
| FR-PA-04b Search Console candidates labelled "real Google query"; no estimated AI volume | ◐ | connection card only — the GSC sync is post-launch |
| FR-PA-05a losing cell → displacement marker linking to the diagnosis | ✓ | pending `GET /projects/{id}/displacements` |
| FR-PA-06 verbatim response, highlights only from the stored offset map, no engine HTML | ✓ | tested with adversarial text; past retention (`raw_expired`, STORY-077 R2) the drawer and the side-by-side show the kept excerpt and the retention note, no highlights, and Raw / Re-parse are disabled with the reason |
| FR-PA-07 unstable prompts explain that the engine varies | ✓ | stability < 0.60 |
| FR-PA-08 Raw ⤓ and Re-parse, both 0 credits | ✓ | `GET /results/{id}/raw` (302, `redirect: manual`), `POST /results/{id}/reparse` (contract) |
| Filters: presence, sentiment, intent, stability, topic, sort — mirrored to the URL | ✓ | position class ◐: the matrix cell has no position class yet (api-gaps) |
| Live Answer drawer (ui-ux §9): entities with evidence spans, citations, render form, position class, flags; Raw, Re-parse, Diagnose displacement, Create task — all free | ✓ | `GET /results/{id}` (contract) |

## Competitors & Displacement (page-inventory §7, D1)

| ID | Status | Notes |
|---|---|---|
| FR-CO-01a comparison table: blended and per-engine score, share of voice, sentiment, citation share, head-to-head win; sortable; up to the cap | ✓ | pending `GET /projects/{id}/competitors/panel` |
| FR-CO-02a detected-not-tracked entities inline with appearances and `+track` that backfills from stored facts, 0 credits | ✓ | pending `POST /projects/{id}/competitors` |
| FR-CO-03a displacement card: before/after, who took it with prominence and class, citation gap, concept gap — each linked to evidence | ✓ | |
| FR-CO-04a feed ranked by impact, filterable by engine, recovered losses marked | ◐ | filter by kind: the demo only produces `presence_lost` events |
| FR-CO-04b Create recovery plan with the task count on the control | ✓ | pending `POST /displacements/{id}/recovery-plan` |
| FR-CO-05a both answers side by side with entity highlighting | ✓ | |
| FR-CO-06a tracking changes are annotated on the Growth Map | ✓ | `competitor_added` milestone |

## Sources (page-inventory §8)

| ID | Status | Notes |
|---|---|---|
| FR-SR-01a domains ranked by influence with citations, distinct prompts, class, presence and gap severity; top URLs expandable | ✓ | pending `GET /projects/{id}/sources?timeframe=` |
| FR-SR-02a presence verified by fetching the cited URL, cached 30 days | ✓ | verified date on the ✓/✗ tooltip; competitor-owned shows n/a |
| FR-SR-03a playbooks only for critical/high gaps on seedable domains | ✓ | the demo returns 409 otherwise; Action Items "Playbook" deep-links `?playbook=` |
| FR-SR-04a playbook quotes the platform's rules with a link, outline, disclosure, do-not list, "Nominara never posts on your behalf" | ✓ | pending `GET /projects/{id}/sources/{domain}/playbook` |
| Compare to competitors, CSV export gated by `exports.csv` | ✓ | export runs client-side from the loaded index |

## GEO Insights (page-inventory §9, product-spec §16, D6)

| ID | Status | Notes |
|---|---|---|
| FR-GEO-UI-01 digest of every analysis, highest lever promoted, each expands to full detail; feeds Overview levers | ✓ | `?analysis=` deep-links; A8 has no slug and is never shown |
| FR-GEO-UI-02 / FR-GEO-02 evidence base on every analysis; below the minimum it says what it needs instead of a number | ✓ | statuses `ready · low_confidence · insufficient · post_launch` come from the API |
| FR-GEO-UI-03 no recommendation without corpus prevalence plus a sourced snippet | ✓ | asserted in `tests/geo.test.ts` |
| FR-GEO-UI-04 verifiable concepts (compliance, metric, pricing) warn and are never auto-applied | ✓ | copy-phrase only; patch carries `requires_human_review` |
| FR-GEO-UI-05 draft recompute is free, no page editor, output is a copy-ready patch with a precondition hash | ✓ | 400 ms debounce, `PATCH /geo/alignment/{id}`; timing shown |
| FR-GEO-UI-06 projected gain labelled a modeled estimate | ✓ | `METRIC_COPY.projected_gain_caveat` |
| FR-GEO-01 every analysis ends in a task or "no action needed" | ✓ | tasks are engine-targeted where the analysis is (A4) |
| A1–A6 detail views; A7 shown as built, enabled after launch | ✓ | A2 score withheld on high disambiguation risk; A5 never recommends a topic below 50% achievability |

## AUX Health (page-inventory §10, aux-and-geo-analysis §2–§5)

| ID | Status | Notes |
|---|---|---|
| FR-AX-UI-01 score, five subscores (freshness + entity share a slot), delta, hard-cap banner | ✓ | the demo computes scoring-models §7 from the open findings; Command Center reads the same number |
| FR-AX-UI-02 findings by impact with measured value, threshold, URL, evidence, fix; `Copy patch` when auto-fixable | ✓ | the AI consequence leads each finding; patches show the precondition hash and review warning |
| FR-AX-UI-03 rendering ↔ schema cross-links | ✓ | Overview "price ✗ ← AUX-R-012" opens the finding; the finding links back to D4 |
| FR-AX-UI-04 resolved only by a later audit | ✓ | no resolve control; the demo returns 422 if a client tries; resolved list says which audit |
| FR-AX-UI-05 unverified domain: public-surface scope, verify CTA, every excluded rule named | ✓ | verification uses the contract endpoints (`/projects/{id}/domain-verification`) |
| FR-AX-UI-06 manual re-audit priced on the control; scheduled and post-fix audits labelled free | ✓ | always confirmed in a modal (there is no undo endpoint for audits) |
| Won't fix with reason, back for review in 180 days, excluded from the score | ✓ | |
| "Create tasks from all open findings" | ✓ | one `create-task` call per finding; existing tasks are linked, not duplicated |

## Action Plan (page-inventory §11, D5)

| ID | Status | Notes |
|---|---|---|
| FR-AP-UI-01 four statuses, impact order by default, sort by priority / age / goal; no manual ordering | ✓ | no ordering field anywhere (asserted) |
| FR-AP-UI-02 auto tasks show the rule and link to their evidence | ✓ | AUX, displacement, source gap, sentiment, rendering, GEO, visibility drop |
| FR-AP-UI-03 goal panel with component metrics; tasks grouped by contribution | ✓ | one goal at a time, switchable; `?goal=` |
| FR-AP-UI-04 dismissal needs a reason; resurface date shown; leaves the open count | ✓ | |
| FR-AP-UI-05 completing pins a milestone, schedules +48 h / +14 d, shows measured delta with confidence and the caveat | ✓ | milestone appears on the Growth Map |
| FR-AP-UI-06 copy-ready patch with precondition hash; no deploy control | ✓ | shared `PatchBlock` (AUX and Plan) |
| FR-AP-UI-07 authority findings expose `Playbook` | ✓ | |
| Assignee, due date, comments, timeline (api-specification §3 Tasks) | ✓ | member names are pending on the members row |

## Attribution (page-inventory §12, D3 — post-launch)

| ID | Status | Notes |
|---|---|---|
| FR-OA-UI-01 one-line snippet or a connection, live "receiving data" indicator; usable without it | ✓ | says what it would reveal and how to enable; polls until the first visit |
| FR-OA-UI-02 sessions and conversions by engine, joined to citations per URL, with the pattern; substitution flagged | ✓ | flagged patterns sort first |
| FR-OA-UI-03 permanent measured-floor caveat; never extrapolated | ✓ | `METRIC_COPY.attribution_floor` |
| FR-OA-UI-04 Search Console beside, with its own limitation note | ✓ | |
| FR-OA-UI-05 correlation only | ✓ | |

## Reports (page-inventory §13, integrations-and-sharing §2–§5)

| ID | Status | Notes |
|---|---|---|
| FR-RP-UI-01 compose by sections, live themed preview, export PDF/CSV or mint a read-only link; unavailable options disabled naming the tier | ✓ | entitlements: `exports.pdf_per_cycle`, `exports.csv`, `share_links.enabled` |
| FR-RP-UI-02 non-removable methodology footer (data-through, engines, timeframe, sample size, live-capture ratio, scoring version) | ✓ | generated server-side; present in the preview, the CSV and the PDF even with branding hidden |
| FR-RP-UI-03 scheduled reports: cadence, recipients, delivery history with failure reasons; never silently skipped | ✓ | cap skips are listed as `skipped — export cap` with the reset date |
| Share tokens: password by default (no-password needs acknowledgement), scope tabs, hide competitors, timeframe lock, domains, view cap, expiry, secret shown once, immediate revoke | ✓ | the portal itself (`/r/{token}`) is built with the portal target |
| Patches touching a claim need an acknowledgement before copying | ✓ | AUX, Plan and alignment patches |

## Tools (page-inventory §14, product-spec F9)

| ID | Status | Notes |
|---|---|---|
| FR-SCAN-01a flat price on the control with balance and "scheduled tracking: unaffected" | ✓ | price from `TOOL_SCHEDULE`; confirmed figure echoed (`409 price_changed` otherwise) |
| FR-SCAN-01b results stream per engine over SSE; cached engines show their true capture age | ✓ | `app/api/stream/tools/[tool]` relays the stream (server actions cannot stream) |
| FR-SCAN-01c one sample per engine, "≈" on estimates | ✓ | |
| FR-SCAN-01d/e stored snapshot, searchable, pinnable; reopening is one GET and free | ✓ | `/tools/runs/{id}`; tested wallet unchanged |
| FR-SCAN-01f `not tracked` chip and verbatim notes | ✓ | |
| FR-SCAN-01g convert modal: prefilled, project and prompt slots stated, 0 credits after; cap → add-on/upgrade in place | ✓ | one modal for every tool (FR-TL-09) |
| FR-SCAN-01h partial runs name failed engines; nothing captured → nothing charged | ✓ | |
| FR-SCAN-01i/j in-place purchase; daily and monthly limits shown separately | ✓ | daily counter is a pending wallet field |
| FR-TL-01a…h Prompt Research: free discover, pay per kept, estimate recomputes, 10-prompt cap blocked in the form, brand-agnostic ranking, "mentioned once" collapsed, export kept, link to deep scan | ✓ | |
| FR-TL-02a…d Competitor Finder: one capture, every name evidenced with its excerpt, scope stated | ✓ | |
| FR-TL-03a…f AUX Audit: site files free (24 h cache), full audit priced per band, verification controls scope, raw vs rendered shown, patches included | ✓ | over 25 pages the price is confirmed first |
| FR-TL-04a…e Schema Builder: nine types, required blocks copy, recommended as suggestions, consequence first, no network on paste, check a stored fetch | ✓ | vocabulary `schema-vocab@2026.08` |
| FR-TL-05a…d Compare Runs: same tool and input, word-level excerpt diff, audit resolved/new, retention stated, empty state prices the second run | ✓ | |
| FR-TL-06/07/10 one timeline; no engine picker; unavailable tools named | ◐ | per-tool plan gating for the free tier's AUX audit still renders as available |

## Settings (page-inventory §15)

| Screen / ID | Status | Notes |
|---|---|---|
| Workspace — FR-SET-01 region read-only; deletion one-way with typed confirmation (30-day grace) | ✓ | step-up is server-side; scoring weights shown, editable on Enterprise only |
| Team & Access — FR-SET-02 roles, project scoping on invite, seats; FR-SET-03 ownership transfer with pre-flight checklist; API keys (secret once); SSO/SCIM gate | ✓ | active sessions list in Settings › Security (STORY-096 AC4/AC7): `GET /me/sessions`, single revoke with step-up retry; revoking the current session goes to sign-in |
| Your sign-in — passkeys and linked accounts | ✓ | contract endpoints `/me/passkeys`, `/me/oauth` |
| Trust & Access — FR-SET-04 support grants, audit log with filters and export (gated), security events | ✓ | |
| Billing & Usage — FR-SET-05 wallet with expiry, daily and tier counters, verbatim schedule, ledger with filters and CSV, spend by project, invoices, packs, auto top-up (off, capped) | ✓ | ledger uses the contract endpoint; daily caps are meters from `GET /billing/usage` (hidden when `cap` is null); pending retention purge list in Settings › Workspace (STORY-096 AC3); the full export before the purge (STORY-185: request with step-up, building/ready/failed/expired/superseded, download through `/api/retention-export/{id}/download`) |
| Plan & Add-ons — FR-SET-07 resolved values from `/billing/entitlements` beside the tier snapshot; add-ons (extra project carries its prompt slots) | ✓ | deferred keys and the fair-use ceiling never render; custom domains (launch + 30 d) hidden |
| Integrations — FR-SET-06 Search Console read-only with health and data frontier; beacon per project; gated tiers disabled | ✓ | |
| White-label — theme editor, server-side contrast check, live preview using the portal's own frame, share-link manager with access log, scheduled reports | ✓ | asset upload is a URL field until `/agency/theme/assets` exists |

## Client portal (page-inventory §16)

| ID | Status | Notes |
|---|---|---|
| FR-POR-01 password gate, nothing in the initial HTML, 5 failures lock 15 minutes | ✓ | tested |
| FR-POR-02 themed from the stored theme; branding hidden when entitled | ✓ | |
| FR-POR-03 read-only by construction | ✓ | the portal target compiles only `*.portal.ts(x)` into `.next-portal/`: the `/r/{token}` page, the session mint and five GET reads — no product route or mutating action exists in it (guard test). The `SELECT`-only DB role is the API's layer |
| FR-POR-04 scope, hide competitors, locked timeframe | ✓ | tested |
| FR-POR-05 views logged; expiry, view cap and revocation enforced on every request | ✓ | revoke kills an open session (tested) |
