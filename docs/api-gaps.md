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
| `GET /results/{id}/raw` (the frontend needs the URL, not a browser redirect) | Live Answer "Raw" | §3 Tracking |
| `POST /results/{id}/reparse` → before/after | Live Answer "Re-parse" | page-inventory FR-PA-08 (not in the registry) |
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
4. **`POST /workspaces` takes no slug and no plan.** Step 3 shows the slug (auto, editable) and
   the plan choice; the slug is not sent, and a paid plan goes through checkout.
5. **No pre-creation fingerprint.** FR-ONB-04 wants category / verticals / CMS suggestions on URL
   blur, before a project exists. The UI calls `POST /projects/fingerprint` (not in the spec); a
   failure is silently non-blocking. Needs a spec entry or a different design.
6. **No free retry for an all-degraded first run.** Step 5 must offer a retry; the only run
   trigger is the paid deep scan. The retry button currently re-checks status.
7. **`cadence_runs_per_cycle` reports only the full-set cadence.** FR-CRD-17 wants the real split
   (e.g. "daily on the priority subset; weekly full"). The engine table renders the field as is.
8. **No scoring-version boundaries in the growth-map payload.** ui-ux §7 asks for a
   version-boundary marker; nothing in the contract carries it yet.
10. **The matrix cell has no `position_class`.** page-inventory §6 filters the matrix by position class; the filter is shown disabled until the cell carries it.
9. **Run discovery.** The first-results panel learns the onboarding run from `run.progress` events
   (`POST /projects` returns no run id). Returning one would allow a status link immediately.
