# Checkpoint-4 fix pass, frontend lane (7day/fe, from 4d9cdb3)

Items: STORY-076b FE (money), NEW-A-1 AC2/AC3, NEW-D-3 FE, NEW-E-FE (portal overview), STORY-075a FE, NEW-D-6 FE (cap input, listed in the QA failedCriteria though not in the fix-pass numbered list).

Contract source, said plainly: the installed `@nominara/client` (from `api-wt-int/client`, `src` generated 2026-10-08 19:27) is OLDER than `api-wt-int/contracts/openapi.generated.json` (2026-10-09 11:40). It does not yet declare the `Idempotency-Key` header on `POST /v1/displacements/{id}/recovery-plan`, nor `pagination`/`cursor`/`limit` on `GET /v1/billing/credit-packs`. The wrappers send both through the untyped `headers` / `params()` paths, following the OpenAPI document and the API's `contracts/billing/*.schema.ts`. Regenerating the client (`pnpm client:generate`, API repo) lets the casts go; nothing here needs to change.

RED commits (tests only): 4318fa0 (15 failing across 7 files), 1e39b1f (demo add-on catalog, 1 failing; shown red against the unfixed demo file), fc66768 (NEW-D-6, 1 failing; "max" received "10"). The RED run exited 1 each time.
Fix commits: 2ef5452 (typed client, audit log, credit packs, demo shapes), dddc9fd (add-ons, checkout return, demo checkout, cap max, e2e).

## Criteria to tests

| Criterion | Test |
|---|---|
| STORY-076b: one click on "add a seat" with 2 held sends quantity 1 | tests/fe4a-ui.test.tsx "STORY-076b FE: one click on add a seat with 2 held sends quantity 1 ..." |
| STORY-076b: wire sends `{kind, quantity}` as units to add, with an Idempotency-Key | tests/fe4a-wire.test.ts "listAddons is a typed GET and addAddon sends the units to ADD ..." |
| STORY-076b: catalog (display_name, purchasable, price) read from GET /billing/addons; a kind not held shows name and price; non-purchasable is disabled and says why | tests/fe4a-ui.test.tsx "STORY-076b FE: the catalog comes from GET /billing/addons ..." |
| STORY-076b: the demo API matches (POST adds and answers the total; GET lists one entry per kind) | tests/fe4a-demo-shape.test.ts "STORY-076b FE: add-on quantity is the units to ADD ..." |
| NEW-A-1 AC2: createRecoveryPlan is the typed POST with Idempotency-Key; `routeServed.recoveryPlan` and `planAvailable` removed | tests/fe-b-wire.test.ts "FE-B-COMP-2 (checkpoint-4) ..."; tests/fe-b-ui.test.tsx "FE-B-UI-4 (checkpoint-4) ..." |
| NEW-A-1 AC2: the guard no longer has a blind spot (a `${x ? ... : ""}` path is read) | tests/contract-derivation.test.ts "the guard reads a path whose template holds a ternary ..." and "no pending() call targets a method+path the client already serves" (was red on recovery-plan, portal/overview, audit-log) |
| NEW-E-FE: getPortalOverview on the typed client, type derived (`PortalOverview`); the footer tolerates an absent `sample_size` (hide_costs) and prints no count rather than 0 | tests/fe-b-wire.test.ts "NEW-E-FE (checkpoint-4): getPortalOverview ..."; typecheck (Portal.tsx) |
| NEW-D-3: getAuditLog typed with category, actor_id, cursor, limit; returns the page cursor | tests/fe-b-wire.test.ts "NEW-D-3 FE (checkpoint-4): getAuditLog ..." |
| NEW-D-3: actor shown as actor_type plus id (or System), critical severity as a labelled badge, "Load more" follows the cursor and appends; no button on the last page | tests/audit-log.test.tsx (3 tests) |
| NEW-D-3: stale `AuditEntry` deleted from pending.ts | typecheck; tests/contract-derivation.test.ts |
| Credit packs cursor envelope: every page is read | tests/fe-b-wire.test.ts "NEW-D-1 FE (checkpoint-4): listCreditPacks follows the cursor envelope ..." |
| STORY-075a: `?checkout=success` says confirming, polls entitlements, never claims the change; version change reads "updated" and stops polling; version remembered at click is the baseline; `?checkout=cancel` never polls; idle Plan never polls; Upgrade to a non-https path navigates and does not toast "Plan changed" | tests/checkout-return.test.tsx (6 tests) |
| STORY-075a: demo checkout does not mutate the plan synchronously | tests/demo-backend.test.ts "STORY-075a: entitlement_version and plan_key change only after the simulated webhook settles" |
| NEW-D-6: cap input is 1 to 20 | tests/fe4a-ui.test.tsx "NEW-D-6 FE (checkpoint-4) ..." |

## Untouched tests changed, and why

- tests/fe4a-wire.test.ts, tests/fe4a-ui.test.tsx (add-on), tests/fe4a-demo-shape.test.ts: pinned the old "desired total" semantic, which the merged API contract and the owner decision reverse (the suite was green while the wire was wrong). Replaced by the tests above.
- tests/fe-b-wire.test.ts FE-B-COMP-2 and tests/fe-b-ui.test.tsx FE-B-UI-4 asserted "not available yet" for a route that is served now.
- tests/demo-backend.test.ts "creates a project": the plan lands after the simulated webhook, so the test reads the entitlements past the settle time before creating the project.
- e2e/journeys.spec.ts "Sign-up onboarding": Checkout now returns to `/settings/plan?checkout=success` (as the API's success URL does) and waits for "Your plan is updated" before `/onboarding/project`. The click on "Create project" also waits for the fingerprint suggestion first: the first run after the change lost the click to the re-render when the blur-triggered fingerprint answer arrived. No assertion was relaxed.

## Gates (final tree, dddc9fd plus docs)

- `pnpm gate` exit 0: lint 0, typecheck 0, `vitest run` 46 files / 290 tests passed, `next build` 0.
- `pnpm build:portal` exit 0.
- `pnpm test:e2e` (Playwright, demo mode, my own `next dev -p 3187`, stopped afterwards) exit 0, 9 passed.
- Not run: axe, visual regression, contract tests against a deployed preview, any real-API run.

## Deferred to week 2 (out of scope by instruction)

- `open_playbook` deep link (NEW-A-11 AC2): lands on Sources; the contract's target is a playbook slug and the only playbook route is keyed by domain. API gap, see docs/api-gaps.md.
- Section 12 keyboard and axe re-review of the share dialog, share list and views, theme editor and reports-export path (NEW-E-FE AC2); NEW-A-15 AC2 axe walk.
- NEW-A-6 AC4 test (polling fallback when the gateway URL is unset) is still owed; not in this pass.
- `GET /portal/sources` stays `pending()` (unserved); `transfer-ownership`, GSC and domains too.
