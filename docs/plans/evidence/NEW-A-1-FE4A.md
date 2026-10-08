# NEW-A-1 (fe-4a, checkpoint 3) — settings, goals and rendering-quality leave pending()

Lane: 7day/fe-4a (from 7day/fe b0900fe), repo nominara-app. API shapes read from the installed `@nominara/client` types (integration/7day fee788e) and, where the types leave behaviour open, from `api-wt-int/src/modules/billing` and `contracts/tasks`; said plainly because no published contract document exists yet beyond the generated client.

RED commit: fa3a60a — tests/fe4a-wire.test.ts, 9 of 9 failing, exit 1. At the base b0900fe tests/contract-derivation.test.ts was already red on two tests (rendering-quality still listed in pending.ts; 14 pending() calls duplicating served routes); those are the guard this change is measured by.
Fix commit: cfb3346.

## Acceptance criteria

| Criterion | Proof |
|---|---|
| `setAutoTopup` is the typed `PUT /v1/billing/wallet/auto-topup` | tests/fe4a-wire.test.ts "setAutoTopup is PUT ..." |
| `listInvoices`, `getUsage` are typed GETs; the Invoice list shows number (draft has none), period, total + currency, status word, hosted link | tests/fe4a-wire.test.ts "listInvoices and getUsage ..."; tests/fe4a-ui.test.tsx "invoices show the number ..." |
| `listAddons` typed GET; `addAddon` sends `{kind, quantity}` where quantity is the desired TOTAL, with an Idempotency-Key; `removeAddon` is `DELETE /v1/billing/addons/{kind}` | tests/fe4a-wire.test.ts "listAddons is a typed GET ...", "removeAddon is DELETE ..."; tests/fe4a-ui.test.tsx "Add asks for the held total plus one ..." (mutated to +2: fails) |
| An add-on change is a 202 `pending`: the UI says "requested" / "scheduled for the period end", never "added" | tests/fe4a-ui.test.tsx "Add asks ... says the change is requested", "Remove deletes the whole add-on and says it is scheduled" |
| A kind not yet held is still offered (× 0), Remove disabled at 0 | tests/fe4a-ui.test.tsx "a kind that is not held is still offered at × 0" |
| Auto-top-up is read from the wallet's `auto_topup` (there is no GET route); a `payment_failed` auto-disable is named; saving folds the answer into the cached wallet without a refetch | tests/fe4a-wire.test.ts "the wallet's auto_topup is the read path"; tests/fe4a-ui.test.tsx "no separate auto-top-up request ... payment failed is named", "saving auto top-up folds the answer into the cached wallet" |
| `listGoals` / `createGoal` typed; a topic goal is `topic_authority` + `prompt_cluster_id`, a whole-project goal is `engine_score` with no cluster; baseline never sent | tests/fe4a-wire.test.ts "listGoals ...", "a goal with a topic is a topic_authority goal ..." |
| Goal card reads `baseline`/`current`/`target`, `progress_pct` null (shown "—", never 0) when the sample is insufficient, optional target date | components/plan/PlanSection.tsx; demo conformance in tests/fe4a-demo-shape.test.ts "a goal is created with kind and target ... progress is null" (no component test for the card itself) |
| `getRenderingQuality` typed GET; pending.ts shape and the `renderingQuality` availability flag removed | tests/fe4a-wire.test.ts "rendering quality is a typed GET"; tests/contract-derivation.test.ts "pending.ts declares no shape for an endpoint the client serves" (was red, now green) |
| Rendering card: an unmeasured attribute shows "—" (never 0%), a measured one its share | tests/track-a-unserved-ui.test.tsx "NEW-A-1 fe-4a: the rendering card reads GET /rendering-quality ..." |
| Demo backend answers the served shapes (one code path in both modes) | tests/fe4a-demo-shape.test.ts (5 tests) |
| No pending() call targets a served route in settings.ts, tasks.ts, projects.ts | tests/contract-derivation.test.ts "no pending() call ..." — the 13 remaining entries are aux.ts (3), competitors.ts (1), portal.ts (3), prompts.ts (1), reports.ts (5): other lanes' |

## Untouched tests changed, and why

- tests/track-a-unserved-ui.test.tsx "the rendering card says per-attribute detail isn't available yet": that sentence is only true while the route is unserved. It is served now, so the test proves the same honesty property for the new state (null coverage is a dash, not 0%).
- tests/track-a-unserved.test.ts: `getRenderingAttributes` removed from the unserved list (availability.ts says to, when a route lands); the "no unserved route is called" and "pending() sits behind the gate" tests are unchanged.
- tests/aux.test.ts: reads the price cause (AUX-R-012) from `blended.attributes[].cause` instead of the old `attributes[].cause`; the property (a missing price names its open finding) is the same.
- tests/settings-portal.test.ts: POSTs `{kind, quantity}` and expects 202 pending, then the same entitlement assertion.

## Stated plainly

- **Add-on prices before the first unit.** The decision file says GET /billing/addons also lists the purchasable catalog with prices; the served code (`BillingAddonsService.list`) lists only add-ons in force. The Plan screen therefore shows the unit price only for a held add-on and says so otherwise. Needs the API lane (catalog rows) or a decision.
- **POST quantity.** The decision file says POST quantity ADDS to the held quantity; the generated client type and the service both say it is the desired TOTAL (a lower total is 409, removal is DELETE, scheduled for period end). The UI follows the code/type: Add asks for held + 1. The decision text and the code disagree; one of them needs correcting.
- **Remove** removes the whole add-on at the period end (DELETE has no quantity); the old "−" (one unit) button is gone. The mutation answer is `pending`, so the held count moves only when the webhook reconciles.
- `getAutoTopup()` was deleted, not wired: there is no GET route; the wallet carries `auto_topup`.
- Demo mode applies add-on changes at once but still answers 202 pending (no webhook in the demo).
- The `max` attribute on the "At most per cycle" input is still 10 (ck_autotopup_bounded allows 1..20, per the checkpoint-3 mismatch note); not changed here, not in scope.
- Not run: Playwright, axe and visual regression (the lane may not use ports 3000/3199/4000, and no e2e spec covers these screens); contract tests against a deployed preview; a real API call. Component tests exist for the add-on, auto-top-up and invoice paths, none for the goal card or the Overview rendering card beyond the attribute row.
- Goal create form: the date is now optional (the API's is optional).

## Gates (cfb3346)

- `pnpm lint` — exit 0.
- `pnpm typecheck` — exit 0.
- `pnpm test` — 245 passed, 1 failed, exit 1. The one failure is tests/contract-derivation.test.ts "no pending() call targets a method+path the client already serves": 13 entries, all other lanes' (list above), none in settings.ts, tasks.ts or projects.ts.
- `pnpm build` — exit 0.
