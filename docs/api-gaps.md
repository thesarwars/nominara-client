# What the frontend needs from nominara-api

Checked against `nominara-api` `main` (generated `@nominara/client` 0.0.0). Every item names
where the frontend handles it today.

## Documented endpoints not served yet

The UI calls these through `lib/api/pending.ts` (shapes transcribed from api-specification.md).
The demo backend implements them; against a real API the affected panel shows its error state.

| Endpoint | Used by | Spec |
|---|---|---|
| `GET /me` (with the `ws` claim as `active_workspace_id`), `PATCH /me` (persona) | the whole shell; onboarding step 2 | §3 Identity |
| `GET /workspaces/{id}/summary` (plus `engines`: the plan's engine keys) | Command Center matrix | §3 Analytics, FR-DASH-01 |
| `GET /workspaces/{id}/action-items` (with `kind`) | Command Center, Action Items, sidebar count | §3 Analytics |
| `GET /projects/{id}/geo-insights` | Overview — Top three levers | §3 Analytics, FR-OVW-04 |
| `GET /projects/{id}/topics` | Filter bar topic selector | §3 Analytics |
| `GET /projects/{id}/rendering-quality` | Overview — rendering attributes (price, rating) | §3 Analytics |
| `GET /trust/access-grants` | Top bar support-access banner | §3 Identity |
| `GET /tools/runs` | Tools history timeline | §3 Tools |
| `POST /command/parse` | Command bar, unresolved input | §10 |
| `POST /auth/sso/{workspace_slug}/start` | Onboarding step 1 SSO | §3 Identity |
| `POST /billing/checkout-session` (returning `{ url }`) | Onboarding step 3 paid plan choice | §3 Billing |
| `GET /projects/{id}/displacements` | Prompts markers, Competitors feed | §3 Analytics |
| `PATCH /topics/{id}` (rename) and per-topic `visibility_score` / `owner` on `GET /projects/{id}/topics` | Prompts topic chips | §3 Analytics |
| `GET /projects/{id}/competitors/panel`, `POST/DELETE /projects/{id}/competitors` | Competitors table, `+track` | §3 Projects, Analytics |
| `POST /displacements/{id}/recovery-plan`, `POST /displacements/{id}/dismiss` | Displacement cards | page-inventory FR-CO-04b (not in the registry) |
| `GET/POST /projects/{id}/tasks`, `PATCH /tasks/{id}`, `POST /tasks/{id}/complete`, `GET/POST /projects/{id}/goals` | Action Plan, Live Answer "Create task" | §3 Tasks, Analytics |
| `GET /projects/{id}/sources?timeframe=`, `GET /projects/{id}/sources/{domain}/playbook` | Sources index and playbook drawer | §3 Analytics, page-inventory FR-SR-01a…04a |
| `GET /projects/{id}/geo-insights/{analysis}` (summary + detail + actions) and `evidence`/`analyses` on the digest | GEO Insights digest and detail | §3 Analytics, page-inventory §9 |
| `POST /geo/alignment` needs `project_id` in the body; `content.source_md` and `low_confidence` on the §8 payload | Alignment workbench draft field | §3 Analytics, §8 |
| `GET /projects/{id}/aux-audits?limit=1` (latest audit; the spec only has `GET /aux-audits/{id}`), `manual_price` on the audit, `GET /projects/{id}/aux-findings`, `PATCH /aux-findings/{id}`, `POST /aux-findings/{id}/create-task`, `POST /projects/{id}/aux-audits` | AUX Health | §3 AUX |
| `cause` on `GET /projects/{id}/rendering-quality` attributes (the finding that suppresses a missing attribute) | Overview rendering card ↔ AUX | FR-RQ-03, FR-AX-UI-03 |
| `POST /tasks/{id}/comments`, `GET /tasks/{id}/events`, `due_date` on `PATCH /tasks/{id}` | Task drawer | §3 Tasks |
| `name` and `email` on `GET /workspaces/{id}/members` rows (the contract row has only `user_id`) | Assignee pickers, Team & Access | §3 Identity |
| `GET/POST/DELETE /projects/{id}/attribution/config` (snippet, receiving state, GSC status) and `GET /projects/{id}/attribution?timeframe=` | Attribution | §3 Integrations (post-launch) |
| `GET /projects/{id}/reports/methodology?timeframe=` and `POST /projects/{id}/reports/export` (on-demand export; the spec only lists scheduled reports and the portal PDF) | Reports composer and preview footer | FR-RP-UI-01/02 |
| `GET /agency/theme` returning every theme (FR-AGY-01i allows several; the registry shows one) | Report preview, White-label | §3 Agency |
| Tools: `GET /tools/runs/{id}` payload (`result`, `notes`, `expires_at`), `brand`/`input_key` on timeline rows, `daily_lookups` on the wallet | Tools, history, Compare Runs | §3 Tools, FR-SCAN-01j |
| Settings: `GET/PATCH/DELETE /workspaces/{id}`, `PATCH /members/{id}`, `DELETE /workspaces/{id}/invitations/{id}`, `/api-keys`, `/audit-log`, `/billing/credit-packs`, `/billing/wallet/auto-topup`, `/billing/invoices`, `/billing/usage`, `/billing/addons`, `/billing/portal-session`, `/integrations/gsc`, `PUT /agency/theme` | Settings | §3 Identity, Billing, Integrations, Agency |
| Portal: `POST /portal/session` (relayed by the auth proxy as `/api/auth/portal-session`), `GET /portal/overview · /growth-map · /tasks · /sources · /matrix` | Client portal `/r/{token}` | §3 Agency, sharing & portal |

## Contract issues

1. **Path and query parameters are missing from the generated types.** Every `{id}` operation has
   `path?: never`, and scorecards / growth-map have `query?: never`. The frontend passes them
   untyped (`lib/api/transport.ts#params`). Fix in the OpenAPI generator, then that helper can go.
2. **Scorecards and growth map accept only 7d / 30d / 90d.** FR-OVW-03 also asks for 24 h and a
   custom range bounded by retention. The filter bar shows both as disabled with that reason.
3. **Prompt activation pricing.** `POST /projects/{id}/prompts/activate` returns
   `credits_charged: 0` (a literal), while plans-and-entitlements §4 says activation beyond the free
   10 costs 1 credit each. Onboarding therefore only *generates* prompts (free) and says so; please
   confirm which is right before Prompts is built.
4. **`POST /workspaces` and the slug: resolved (STORY-195 AC2, decision 96c).** Step 3 sends the slug (derived,
   editable), warns before submit about the reserved addresses (a copy of the API's list, pinned by
   `tests/reserved-slugs-pin.test.ts`), and words `409 slug_taken` / `slug_reserved`. The plan is still not
   accepted at creation: a paid plan goes through checkout.
5. **Pre-creation fingerprint: resolved (STORY-195, decision 87).** `POST /v1/projects/fingerprint` is
   served by the typed client; the UI shows its category, platform and verticals as suggestions the
   operator accepts, and `status: "unavailable"` or an empty reading never blocks creation.
6. **Free retry of an all-degraded first run: resolved (STORY-195 AC4, decisions 96b).** `POST /projects/{id}/runs/retry` is
   served by the typed client; step 5 offers "Try again — free" and words every 409 reason (`no_first_run`,
   `run_since_first_run`, `not_all_degraded`, `failure_not_degradation`, `retry_already_used`, `run_in_progress`).
7. **`cadence_runs_per_cycle` reports only the full-set cadence.** FR-CRD-17 wants the real split
   (e.g. "daily on the priority subset; weekly full"). The engine table renders the field as is.
8. **No scoring-version boundaries in the growth-map payload.** ui-ux §7 asks for a
   version-boundary marker; nothing in the contract carries it yet.
10. **The matrix cell has no `position_class`.** page-inventory §6 filters the matrix by position class; the filter is shown disabled until the cell carries it.
9. **Run discovery.** The first-results panel learns the onboarding run from `run.progress` events
   (`POST /projects` returns no run id). Returning one would allow a status link immediately.

## Checkpoint 2 (2026-10-08): what the served contract still lacks

The table above predates the regenerated client; most rows are served now. What the app still cannot show, and how it behaves until the API serves it:

| Gap | Behaviour in the app |
|---|---|
| The served task row has no measured impact, copy-ready patch, playbook domain, affected engines, or source link | Absent, never invented: no "measured" line, no Apply-patch button, no playbook link; the source reads "AUX finding / Source gap / Displacement / Content" without a link. |
| `POST /projects/{id}/tasks` takes only `title`, `kind`, `goal_id` | A task created from a GEO action or a Live Answer no longer records where it came from; it reads "Added by hand". |
| `POST /api-keys` requires `permissions`; the form has no picker | New keys are read-only (workspace, project, tracking, AUX, task read) and the form says so. A permission picker is a product decision. |
| `POST /command/parse` cost is typed as the literal 0 (the spec says 1 credit for a model parse) | The command bar shows the served `cost.credits`; the billing schedule still lists 1. One of the two is wrong. |
| `GET /billing/credit-packs` / `min_plan_key` | Shown as served; the app does not filter or gate packs by plan. |
| The credit-pack return URL is `/settings/plan?credit_pack=success\|cancel` | The Plan page shows the return notice and refreshes the wallet for about a minute, or until the balance moves. |
| Verification dates on task completion are nullable | When null the toast says no re-measurement is scheduled. |
| `GET /billing/addons`, `/billing/usage`, `/billing/invoices`, `/billing/wallet/auto-topup`, `/audit-log`, `/agency/domains`, `/integrations/gsc`, `/scheduled-reports`, goals, `/tools/*`, `/projects/{id}/rendering-quality` | Still called through `pending()`; not in the client. |

## NEW-A-15 (2026-10-08): Track A in api mode

Routes the Track A screens use that nominara-api does not serve. In api mode each makes **no request** and the screen says "not available yet" (flags in `lib/api/availability.ts`; the O6 hybrid allow-list is empty; demo mode still serves them from the in-memory backend):

| Route | Screen | Behaviour in api mode |
|---|---|---|
| `GET /projects/{id}/rendering-quality` | Overview, rendering card | "Per-attribute detail isn't available yet" |
| `GET /projects/{id}/displacements` | Prompts markers, Competitors feed | Prompts: a note, no cell marked lost. Competitors: a not-available state (no Retry that cannot succeed) |

`GET /projects/{id}/topics` and `PATCH /topics/{id}` ARE served (controller in `src/modules/prompts/topics.controller.ts`); the plan's "getTopics is unserved" was stale.

**O7b (decision, not an owner answer):** onboarding does not get a discovery-confirm step this week. page-inventory's onboarding (FR-ONB-01..06) has no such step, and the served contract states "confirmation is not required to use the project". `POST /projects/{id}/discovery/confirm` is therefore not called by any screen; `FirstResults` shows the discovery status read-only. Adding a review step is a product call (new screen, per-field accept/override UI) and needs the owner.

## Checkpoint 3, lane fe-b (2026-10-08): wired to the typed client, and the demo allow-list

Now served and called through `@nominara/client` (no `pending()`): `GET /projects/{id}/aux-audits`, `GET /projects/{id}/aux-findings`, `PATCH /aux-findings/{id}`, `POST /displacements/{id}/dismiss`, `GET /projects/{id}/displacements`, `GET /portal/growth-map · /tasks · /matrix`, `GET/POST /scheduled-reports`, `PATCH/DELETE /scheduled-reports/{id}`, `POST /scheduled-reports/{id}/send-now`.

Still not served, so in api mode the control says "not available yet" and makes no request (flags in `lib/api/availability.ts`): `POST /projects/{id}/aux-audits` (the priced manual re-audit), `POST /aux-findings/{id}/create-task`. (`POST /displacements/{id}/recovery-plan` is served since checkpoint 4 and called through the typed client.)

| Gap | What the UI does |
|---|---|
| The generated OpenAPI describes the paginated lists (`aux-audits`, `aux-findings`, `displacements`) with `data` as one row object; the runtime envelope's `data` is the array of rows (`Page` in `src/api/pagination/page.ts`). `listOf: true` is the cause. | `contract.ts` takes the row type from either form (`RowOf`). The API document needs `data: array` for `listOf` routes; a client generated from it types these three as single objects. |
| The audit has no `manual_price`, `credits_charged`, `passed`, `uncapped_score` or `next_scheduled_at`; the finding has no `fix`, `links`, `impact_score`, human `measured`/`threshold` wording or a wont-fix review date | The screen draws only what is served. The re-audit control is disabled ("not available yet") without a price, so no cost is invented. The optional members are `AuxAuditExtras` / `AuxFindingExtras` in `pending.ts`; only the demo fills them. |
| The displacement row names the prompt by id only; it has no `previous_at`, citation `note` or concept `absent_from` | The prompt words come from the prompt list; the other three are not shown. |
| `send-now` answers with the delivery, not the schedule; delivery status can be `logged` (email is only logged) | The card says "logged for N, not emailed yet", never "delivered". |
| `GET /audit-log`, `GET /billing/usage|invoices|addons`, `PUT /billing/wallet/auto-topup`, goals, `rendering-quality` are served by the client but still wrapped in `pending()` | Lane A's contract-derivation entries; unchanged here. |

### The demo allow-list (NEW-A-16)

`lib/api/demo-served.ts` is the single constant of routes still answered by the demo backend while `DATA_SOURCE=api`: geo alignment, attribution, the tools routes and the Search Console connection. The decision is made in `upstream()` before the request; a 404, 5xx or network failure from the API is never replaced by demo data. Every demo response carries `x-nominara-data-source: demo` and no wallet headers; the screens show the Demo-data badge. When the API serves a route, delete its entry (a test fails until you do).

## Checkpoint 4, lane fe (2026-10-09)

- `GET /audit-log`, `GET /portal/overview` and `POST /displacements/{id}/recovery-plan` are on the typed client; the stale `AuditEntry` shape is deleted from `pending.ts`. `GET /billing/credit-packs` is a cursor envelope and `listCreditPacks` reads every page.
- `GET /billing/addons` is the purchasable catalog (a kind not held is listed at quantity 0); `POST /billing/addons` adds, so the Add control sends `quantity: 1`.
- The installed `@nominara/client` (built from `api-wt-int/client/src`, generated 2026-10-08 19:27) is older than `contracts/openapi.generated.json` (2026-10-09 11:40): it does not yet declare the `Idempotency-Key` header on the recovery-plan POST or the `cursor`/`limit` query and `pagination` member on credit packs. The wrappers send both through the untyped `headers` / `params()` escape hatches; regenerating the client (`pnpm client:generate` in the API repo) makes the types match and needs no change here.
- `open_playbook` opens the playbook: the API carries the domain on `primary_action.domain` (STORY-089, api branch `story/089-primary-action-playbook`). A task naming no source domain has `domain: null` and lands on Sources.

## Wave 4 (2026-10-26): STORY-034, STORY-181 and STORY-053 served

- `POST /results/{id}/reparse` (STORY-034) and `GET /results/{id}/raw` (STORY-181) are served and called through the typed client; their `routeServed` flags and `pending()` wrappers are gone. The raw route answers 302 with the pre-signed URL in `Location`: the wrapper calls it with `redirect: "manual"` and returns the `Location` (`settleRedirect` in `lib/api/transport.ts`); a 404 (a legacy row with no raw object) and a 403 (re-parse by a non-owner/admin) stay the API's problem and are said in words in the drawer.
- An AUX finding serves `patch` (STORY-053: the `Patch` schema: `patch_id`, `kind` jsonld|markdown|robots|html_fragment, `target_url`, `content_after`, `preconditions`, `free`, `credits_charged: 0`, ...). It is no longer an extra: `AuxFindingExtras.patch` is deleted, the demo serves a conforming value (`toWirePatch`), and the AUX row reads it through `patchView` (`lib/api/patch-view.ts`). The task and tool surfaces still carry the older `Patch` shape from `pending.ts`.
