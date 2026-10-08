# NEW-A-15 — Track A screens on real data (api mode)

Branch `7day/fe`, worktree `app-wt-fe`. Depends on NEW-A-5, NEW-A-6, NEW-A-14 (their evidence files). No migration, no dangerous area, no `api/` file touched.

## Scope statement

This item is the **code** half of "walk every Track A screen in api mode". No real API was run in this lane, so every claim below is either (a) proven by a test in this repo over the real wrappers/components with the transport or fetch observed, or (b) explicitly deferred to **NEW-A-17** (the real-API run). Nothing in this file claims a run against a live API.

## Commits

| Commit | What |
|---|---|
| `e62fedd` | RED: `tests/track-a-unserved.test.ts`, `tests/track-a-unserved-ui.test.tsx` |
| `41394fe` | RED: `tests/wallet-headers-global.test.tsx` |
| `00a3a4c` | RED: `tests/matrix-cell-honesty.test.tsx` |
| `af94976` | GREEN: `lib/api/availability.ts`, `notAvailableYet` in transport, wrappers gated, `NotAvailableYet` state, drawer/Prompts/Competitors/Overview wiring, global wallet listener, MatrixCell fixes, `docs/api-gaps.md` |

## RED

- `e62fedd`: `pnpm vitest run tests/track-a-unserved.test.ts tests/track-a-unserved-ui.test.tsx` exit 1, **10 failed, 7 passed** (the 5 api-mode no-request tests and the pending-gate test failed; 4 UI not-available tests failed. The 5 demo-mode tests, the served-path test and the drawer highlight test pass on purpose: they pin behaviour that must not regress).
- `41394fe`: `pnpm vitest run tests/wallet-headers-global.test.tsx` exit 1, **1 failed, 2 passed** (an `unwrap` without a sink did not update the wallet cache; the two negative cases pass on purpose).
- `00a3a4c`: `pnpm vitest run tests/matrix-cell-honesty.test.tsx` exit 1, **3 failed, 2 passed** (a `skipped` cell drawn as a failure; `brand_present: null` read as "Not mentioned"; a null share of voice drawn as `0%`).

## Acceptance criteria (track-plans.json NEW-A-15)

### 1. The full loop works in api mode on a business workspace (create project, discovery, generate 15, activate, deep scan; matrix shows gemini live and five demo-badged; drawer opens a real Gemini answer with highlights)

**Not met by this lane alone: the end-to-end loop needs a running real API and a business workspace: collected in NEW-A-17.** What is proven here, per step, at the interface layer:

| Step | Proof in this repo |
|---|---|
| create project | `tests/contract-migration.test.ts` and `tests/deep-scan-wire.test.tsx` (typed client, body, Idempotency-Key; NEW-A-1/NEW-A-9). Onboarding e2e in demo: `e2e/journeys.spec.ts` "Sign-up onboarding reaches first results". |
| discovery | `FirstResults` reads `GET /discovery` through the typed client (`lib/api/projects.ts#getDiscovery`); not changed here. Confirm step: see **O7b** below. |
| generate (15) / activate | `lib/api/prompts.ts#generateBatch` / `activatePrompts` through the typed client; demo contract in `tests/prompts.test.tsx` > "manual prompts are free; generated prompts are priced per activation; caps bind all-or-nothing". |
| deep scan | `tests/deep-scan-wire.test.tsx`, `tests/deep-scan-headers.test.ts` (NEW-A-9). |
| matrix: gemini live, five demo-badged | Column provenance: `PromptsSection` renders `DataSourceTag` per engine column from `matrix.engines[].data_source` (`tests/honesty.test.tsx`/`tests/data-source.test.tsx` cover the tag; the served `data_source: live|demo|mixed|null` vocabulary is the one in `contracts/tracking/matrix-response.schema.ts`). The cell's own `aria-label` carries "Demo data"/"Mixed data". A real matrix with live Gemini cells: NEW-A-17. |
| drawer opens a real answer with highlights | `tests/track-a-unserved-ui.test.tsx` > "NEW-A-15: renders the stored answer as text with the offset-map highlight only" (a `<script>` in the answer is text; exactly one `<mark data-entity-id>` from `highlight_map`). Also `tests/prompts.test.tsx` XSS cases. A real Gemini answer: NEW-A-17. |

### 2. Every Track A screen passes the §12 checklist (four async states, keyboard path, honesty rules: pending, failed and not-mentioned distinct; no interpolation across data gaps)

| §12 item | Status |
|---|---|
| Four async states | Overview, Prompts, Plan, Deep scan status: loading skeleton and error+Retry on 503/unreachable: `tests/async-states-503.test.tsx` (NEW-A-6, 12 tests). Empty states: each section's own. New here: a route the API does not serve is a fourth, distinct reading ("not available yet", `role="status"`, no Retry that cannot succeed): `tests/track-a-unserved-ui.test.tsx` > Prompts / Competitors / rendering card / drawer buttons. |
| Pending, failed, not-mentioned distinct; absence is not zero | `tests/matrix-cell-honesty.test.tsx` (5 tests). **Defects fixed**: `skipped` (a cache layer answered) was drawn as a capture failure; `brand_present: null` was read as "Not mentioned"; `sov: null` was drawn `0%`; a null rank drew a blank badge. Mutation not run (no mutation tooling in this repo); each of the three RED assertions fails against the pre-fix cell. |
| No interpolation across data gaps | Gap rendering is the shared chart wrapper (dashed segment): `tests/honesty.test.tsx` (earlier items). Not re-touched here. |
| Wallet headers feed the chip (NFR-UI-09) | `tests/wallet-headers-global.test.tsx` (3 tests): `unwrap` now feeds the wallet cache from ANY response via a listener registered in `app/providers.tsx`; before, only calls that passed a sink did (the matrix-adjacent reads, the drawer, domain verification, discovery and run status did not). Reads the active workspace from the cached `/me` at response time, so a response after a switch lands in the new workspace's wallet; never creates a wallet entry that was not loaded. |
| Keyboard path, focus order and ring | Unchanged primitives (`Button`, `Drawer`); the new disabled drawer buttons keep their position and carry a `title` naming the reason. **Axe and a keyboard walk were not run in this lane.** |
| Chart table equivalents, colour-only status, metric-label popovers, trend suppression, free labels, entitlement gates, URL-mirrored filters, one request per chart, precise invalidation, hex/spacing/copy | Not re-audited screen by screen here; covered by the existing suites (`honesty.test.tsx`, `guards.test.ts`, `deep-scan*.test.*`) and lint. The new strings are literal in components (`Displacement markers aren’t available yet…`, `Per-attribute detail isn’t available yet`): they are availability notices, not metric definitions, so `lib/copy/metrics.ts` does not own them. **A full §12 pass on each screen against a running app is NEW-A-17.** |
| Residual (not fixed) | `PromptsSection` passes `wallet.data?.available ?? 0` to the generate dialog: with the wallet not yet loaded the dialog would read "Wallet 0" (it fails closed: activation is disabled). Not changed, to keep the diff to the story; flagged. |

### 3. No Track A screen calls a route the API does not serve except through an explicit O6 allow-list

- `tests/track-a-unserved.test.ts` > "every typed-client path in a Track A wrapper is in the served OpenAPI" (projects, prompts, analytics, tracking, session wrappers vs the built client's `types.d.ts`).
- > "every pending() call in a Track A wrapper sits behind the availability gate (the O6 allow-list is empty)".
- > "<fn> issues no request and reports not-available-yet (api mode)", for `getRenderingAttributes`, `fingerprintUrl`, `getDisplacements`, `getRawUrl`, `reparseResult`: a `fetch` spy is never called; result is `{ ok:false, status:404, error.details.reason:"not_available_yet" }`.
- > "<fn> still reaches the demo backend in demo mode" (5 tests): demo behaviour unchanged.
- **O6 is not answered by the owner.** The implemented position is the strictest reading: the allow-list is **empty**; no demo data in api mode (consistent with the STORY-169 rule "client demo data only behind the flag"). Non-Track-A screens still call routes the API does not serve (aux, geo, tools, reports, tasks, competitors panel, settings) and will show their error state in api mode; that is the risk the plan recorded, unchanged.
- `getTopics` is **served** (`src/modules/prompts/topics.controller.ts`, `GET /v1/projects/{id}/topics`); the story text listing it as unserved is stale. `fingerprintUrl` degrades silently as FR-ONB-04 allows.

### Story notes

- **O7b (decision, flagged for the owner):** no discovery-confirm step added to onboarding. page-inventory's onboarding has none, and the served contract says confirmation is optional. `POST /discovery/confirm` is called by no screen. Recorded in `docs/api-gaps.md`.
- Story says "Wallet headers flow into the wallet cache (NFR-UI-09)": done, see §12 row above. No wallet-endpoint polling was added.
- Spec contradiction to carry to the docs repo (no `.git` here): none found.

## Gates at tip `af94976`

| Command | Exit |
|---|---|
| `pnpm lint` | 0 |
| `pnpm typecheck` | 0 |
| `pnpm test` | 0 (31 files, 173 tests) |
| `pnpm build` | 0 (inside `pnpm gate`) |
| `pnpm gate` | 0 |
| Playwright, demo mode, dev server on :4150 (`E2E_BASE_URL`) | 0, 7 passed |

Not run: axe accessibility pass, visual regression, contract tests against a deployed preview, any run against a real API (all NEW-A-17 / merge step). Tracing/OpenTelemetry is not part of this item.
