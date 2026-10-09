# NEW-A-1 — typed client everywhere it serves; typecheck and gate green (checkpoint 2)

Branch `7day/fe`, worktree `app-wt-fe`. Client rebuilt first: `pnpm --dir ../api-wt-int/client build` (exit 0), then `pnpm install` (exit 0).

## Commits

| Commit | What |
|---|---|
| `db45e37` | typecheck fix: an absent `blend` is not disclosed, an absent engine `data_source` is `null` (3 errors, no widening to `any`) |
| `2e65fc6` | RED: `tests/contract-migration.test.ts`, `tests/contract-migration-demo.test.ts`, `tests/credit-pack-checkout.test.tsx` |
| `ef3a025` | GREEN: fifteen served endpoints through the typed client, demo serves the wire shapes, pack checkout redirect |
| `ca65e50` | demo pack settlement asserted (a mutation survived the first version) |
| `0ccad49` | `docs/api-gaps.md`: what the served contract still lacks |

## RED

- Before `db45e37`: `pnpm typecheck` exit 1, 3 errors (`components/overview/VisibilityPanel.tsx(38,30)`, `components/prompts/PromptsSection.tsx(308,46)`, `lib/demo/data.ts(321,5)`); `pnpm vitest run` exit 1, 2 failures in `tests/contract-derivation.test.ts` (15 duplicate paths).
- `2e65fc6`: `pnpm vitest run tests/contract-migration.test.ts tests/contract-migration-demo.test.ts tests/credit-pack-checkout.test.tsx tests/contract-derivation.test.ts` exit 1: **24 failed, 2 passed**, 4 files failed (the credit-pack suite fails to load because `lib/billing/pack-return` did not exist).

## Acceptance criteria (track-plans.json NEW-A-1)

| # | Criterion | Proof |
|---|---|---|
| 1 | `pnpm typecheck` exits 0 against the regenerated client | `pnpm typecheck` exit 0 at `db45e37` and at tip `0ccad49` |
| 2 | `lib/api/contract.ts` derives every Track A type; nothing in `lib/api/pending.ts` duplicates a path the client has (action-items removed) | `tests/contract-derivation.test.ts` > "no pending() call targets a method+path the client already serves" (the `UNMIGRATED` allow-list is **deleted**; it now asserts `[]`) and > "pending.ts declares no shape for an endpoint the client serves". The fifteen: `tests/contract-migration.test.ts` (reports methodology + export, access grants, workspace GET, invitation DELETE, api-keys list/create/revoke, credit packs list/purchase, command parse, tasks list/create/update/complete/events/comments). |
| 3 | `pnpm gate` exits 0 in demo mode | `pnpm gate` exit 0 at tip: lint 0, typecheck 0, vitest 27 files / 148 tests passed, `next build` compiled |
| 4 | No file in the main api checkout modified | Only `app-wt-fe` was edited. The client build writes `api-wt-int/client/dist` (the integration worktree, as instructed). `api/` was not touched. |

## What each migrated wrapper now does (all asserted)

- `tests/contract-migration.test.ts` > "methodology ... a null data_through is kept null", "export carries the body and an Idempotency-Key".
- > "GET /v1/trust/access-grants", "GET /v1/workspaces/{id}", "DELETE ... invitations/{invitationId}".
- > "API keys list, create (name + permissions, once-only secret) and revoke": create sends `{name, permissions}`; the form creates **read-only** keys (the contract requires `permissions`; there is no picker; recorded in `docs/api-gaps.md`).
- > "credit packs list, and purchase returns the hosted Checkout URL (credits are NOT granted by the response)".
- > "POST /v1/command/parse sends {query}".
- Tasks: > "listTasks follows the cursor and maps the row", "createTask posts {title, kind?, goal_id?}", "does not send goal_id: null", "updateTask maps assignee -> assignee_id and due_date -> due_at", "completeTask ... a null verification stays null", "getTaskEvents and addComment use the served event", "a system actor with no name is shown as Nominara".
- Absence is honest: the served task row has no measured impact, patch, playbook domain or affected engines. They are `null`/empty, never invented (asserted in the cursor test). A null severity renders "UNRATED" (`SeverityBadge`).

## Demo conformance (`tests/contract-migration-demo.test.ts`)

The demo backend returns the served shapes: methodology with `engine_data_sources`; workspace with `status`/`updated_at`/`entitlement_version`; api keys with `name/key_prefix/permissions/revoked_at` (revoke returns the row; create without `permissions` is 400); packs with `display_name/currency`; **purchase grants nothing** and a timer stands in for the webhook (asserted with fake timers, one ledger row); tasks/events/complete in the served shape; command parse takes `{query}`.

## Pack purchase (app half of STORY-076a) — `tests/credit-pack-checkout.test.tsx`

`checkoutTarget` follows only https URLs (a demo path stays in-app; `javascript:`, `//host`, `http:` are refused), `packReturn` reads `?credit_pack=success|cancel` (the API's return URL), the copy never says "credits added", and `usePackReturnRefresh` refetches the wallet about every 4 s for at most 15 tries, stops when the balance moves, and does nothing on an idle page (NFR-UI-09).

## Mutations (each killed by the tests above)

Stop following the cursor; fabricate `measured`; default a null severity to "medium"; accept `http:` checkout URLs; send empty `permissions`; demo pack grants 0. The sixth survived the first version and `ca65e50` added the fake-timer settlement test.

## Existing tests changed to follow the contract (not relaxed)

`tests/plan.test.ts`, `tests/competitors.test.ts`, `tests/settings-portal.test.ts` assert the served shapes now (`assignee_id`, `due_at`, `event` names, `key_prefix`, `source` as a kind). The competitors test counted tasks by `source.href` containing the displacement id; the served row has no href, so it counts the displacement-sourced tasks the recovery plan adds. Same strength: exactly `recovery_task_count` more.

## Gates at tip `0ccad49`

| Command | Exit |
|---|---|
| `pnpm lint` | 0 |
| `pnpm typecheck` | 0 |
| `pnpm test` (vitest) | 0 (27 files, 148 tests) |
| `pnpm build` | 0 |
| `pnpm gate` | 0 |
| Playwright `e2e/journeys.spec.ts`, demo server on :4150 (`E2E_BASE_URL`) | 0 (7 passed) |

Not run: axe accessibility pass and visual regression (no runner in this repo yet); contract-vs-preview (no preview exists).

## Not met this week, with the reason

None of the four criteria is open. Open follow-ups for the API team are in `docs/api-gaps.md`.
