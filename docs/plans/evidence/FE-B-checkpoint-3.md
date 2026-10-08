# FE-B (checkpoint 3) — aux, displacements, portal reads and scheduled reports on the typed client

Branch `7day/fe-4b` (from `7day/fe` at b0900fe), worktree `app-wt-fe4b`. No migration, no `api/` file touched, no port or database used.

## Scope

Wired to `@nominara/client` (no `pending()`): `GET /v1/projects/{id}/aux-audits`, `GET /v1/projects/{id}/aux-findings`, `PATCH /v1/aux-findings/{id}` (`lib/api/aux.ts`); `POST /v1/displacements/{id}/dismiss` (`competitors.ts`); `GET /v1/portal/growth-map|tasks|matrix` (`portal.ts`); `GET /v1/projects/{id}/displacements` (`prompts.ts`); `GET/POST /v1/scheduled-reports`, `PATCH/DELETE /v1/scheduled-reports/{id}`, `POST .../send-now` (`reports.ts`).

Shape source: the client's `dist/types.d.ts` (the generated types, installed from `api-wt-int/client`), cross-read against `api-wt-int/contracts/*` for the paginated-list defect. Nothing was guessed.

Not wired, deliberately (no served route): `POST /projects/{id}/aux-audits` (priced re-audit), `POST /aux-findings/{id}/create-task`, `POST /displacements/{id}/recovery-plan`. They now answer "not available yet" with no request (`availability.ts` flags `manualAudit`, `findingTask`, `recoveryPlan`), the same pattern as NEW-A-15.

## Commits

| Commit | What |
|---|---|
| `7827e9c` | RED: `tests/fe-b-wire.test.ts`, `tests/new-a-16-*.test.tsx` |
| (this branch, GREEN) | `fix(client): FE-B checkpoint-3 ...` and `fix(client): NEW-A-16 checkpoint-3 ...` |

## RED (at 7827e9c)

- `pnpm vitest run tests/contract-derivation.test.ts` (existing guard, baseline b0900fe): exit 1, 2 failed; its list named 22 `pending()` calls the client serves, 13 of them this lane's (aux 3, competitors 1, portal 3, prompts 1, reports 5).
- `tests/fe-b-wire.test.ts`: 4 failed, 7 passed (the other 7 pin URLs/bodies that `pending()` already hit and must not change).
- `tests/new-a-16-demo-allowlist.test.tsx`: 8 failed, 5 passed (the 5 pin that an API 404/5xx/network failure is an error today; they must stay green).
- `tests/new-a-16-badge.test.tsx`: suite fails to load (module absent).

## Acceptance (lane task: wire the listed endpoints, remove `pending()`)

| Criterion | Test file > name |
|---|---|
| No `pending()` for a route the client serves, for aux, competitors, portal, prompts, reports | `tests/contract-derivation.test.ts` > "no pending() call targets a method+path the client already serves": the 13 entries of this lane are gone. The test still fails on 9 entries owned by lane A (settings billing x6, tasks goals x2, projects rendering-quality) and on the header-listed rendering-quality line. |
| GET aux-audits (limit=1), GET aux-findings, PATCH aux-findings | `tests/fe-b-wire.test.ts` > FE-B-AUX-1, FE-B-AUX-2, FE-B-AUX-3 |
| An API error is the problem, not an empty list | FE-B-AUX-4 |
| Unserved aux routes make no request | FE-B-AUX-5, FE-B-COMP-2 |
| POST displacements/{id}/dismiss | FE-B-COMP-1 |
| GET displacements without the availability gate in api mode | FE-B-PROMPTS-1; `tests/track-a-unserved-ui.test.tsx` > the two displacement rows (rewritten, see below) |
| Portal growth-map, tasks, matrix: GET only, null is not 0 | FE-B-PORTAL-1, FE-B-PORTAL-2 |
| Scheduled reports list/create/pause/delete/send-now | FE-B-REPORTS-1 |
| Screens draw only what is served (price, fix, patch, impact absent; null is a dash; controls for unserved routes disabled with the reason) | `tests/fe-b-ui.test.tsx` > FE-B-UI-1 .. FE-B-UI-5 |
| Demo serves the same wire shapes | `tests/aux.test.ts`, `tests/competitors.test.ts`, `tests/reports.test.ts`, `tests/action-items.test.tsx` (field names moved to the wire) |

## Tests changed because an assumption was overtaken (same property still proved)

- `tests/track-a-unserved.test.ts`: the `getDisplacements` "makes no request in api mode" row is removed; the route is served now. The positive request is FE-B-PROMPTS-1.
- `tests/track-a-unserved-ui.test.tsx`: the two "displacement not available yet" rows now assert the screens ask the typed client for `/v1/projects/{id}/displacements` and show no not-available state; the recovery plan (still unserved) is covered by FE-B-UI-4.
- `tests/aux.test.ts`: `wont_fix.resurfaces_at` is now the wire `wont_fix.reason` plus the demo-only `resurfaces_at` extra.
- `tests/competitors.test.ts`, `tests/action-items.test.tsx`: `event_id` is `id`; dismiss returns `{ id, dismissed_at }`.
- `tests/reports.test.ts`: `send-now` answers with the delivery; the schedule's list is re-read.

No threshold, gate or assertion was relaxed.

## Findings for the owner / lane A

1. The generated OpenAPI describes the paginated lists (`aux-audits`, `aux-findings`, `displacements`) with `data` as one row object although the runtime `data` is an array (`listOf: true`). `contract.ts` takes the row type either way (`RowOf`). The API document needs fixing.
2. Several members the screens used are not served (price, fix, patch, impact, review date); see `docs/api-gaps.md` (checkpoint-3 section). The screens show only what is served; the re-audit control says "not available yet".
3. `send-now` returns `logged` while email is only logged; the card says so.

## Gates (worktree `app-wt-fe4b`, final tree)

| Command | Exit | Result |
|---|---|---|
| `pnpm lint` | 0 | clean |
| `pnpm typecheck` | 0 | clean |
| `pnpm test` | 1 | 253 passed, 2 failed: both `tests/contract-derivation.test.ts`, remaining entries owned by lane A |
| `pnpm build` | 0 | |
| `pnpm build:portal` | 0 | |
| Playwright e2e, axe, visual regression | not run | `playwright.config.ts` serves on :3000, a port this lane must not touch; no e2e result is claimed |

Review checklist (ui-ux-guidelines §12): no new screen was added; changed screens keep the four async states (AUX and Competitors unchanged in structure; the displacement feed lost its not-available branch because the route is served). Status stays glyph plus word (delivery `logged` uses the info glyph and text).
