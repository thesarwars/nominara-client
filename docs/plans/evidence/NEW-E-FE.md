# NEW-E-FE — Track E screens on the typed client: methodology footer, export, share links, portal gate, theme

Lane: 7day/fe-2, repo nominara-app. API lanes: e-reports (STORY-097, NEW-E-098b, NEW-E-100a/b), merged at integration/7day f201f35.

## What the client serves today, and what this change could and could not move

Served and now used by the app: `GET /v1/projects/{id}/reports/methodology`, `POST /v1/projects/{id}/reports/export`, `GET|PUT /v1/agency/theme`, `GET|POST /v1/share-tokens`, `DELETE /v1/share-tokens/{id}`, `GET /v1/share-tokens/{id}/views`, `POST /v1/portal/session`.
**Not served by the client yet, so still `pending()` and still listed in pending.ts: the whole portal read surface (`/portal/overview`, `/portal/growth-map`, `/portal/tasks`, `/portal/sources`, `/portal/matrix`) and `/scheduled-reports*`.** Those API stories (098a, 099a/b, 100c) have not merged. The story's "replace pending() in lib/api/portal.ts and the scheduled-report calls" therefore cannot be met this week; the wrappers stay, and the demo routes for them keep their current shapes. Re-run NEW-E-FE for them when the client is regenerated.

RED commits: e0e7836 (footer view and demo shapes: 10 of 10 failing, exit 1, against a skeleton view) and 5be4e48 (portal gate and demo key parity: 8 of 10 failing, exit 1; AC14 and AC17 characterise behaviour that already existed and pass).
Test fixes after the first GREEN run, stated because they touch assertions: tests/track-e-parity.test.ts first asserted that a revoked link and an unknown link return the SAME code; the real API returns `token_revoked` for the first and `unauthenticated` for the second (portal-session.service.ts), so the assertion was wrong and now pins the real codes (both 401). tests/settings-portal.test.ts expected 410 for a read after revoke; the API's code is 401 `token_revoked` (api-specification §2), so the demo and that test follow it.

## Acceptance criteria

| Criterion | Proof |
|---|---|
| Replace pending() with typed client calls for the served Track E endpoints; delete the Track E types from pending.ts | lib/api/reports.ts `getMethodology`/`exportReport` use the client; `MethodologyFooter`, `ReportExport`, `ReportSection` are derived in lib/api/contract.ts; the pending.ts copies are deleted. tests/contract-derivation.test.ts: duplicates went from 15 to 7, none in Track D/E |
| Demo routes follow the final contract shapes | tests/methodology-footer.test.tsx "AC8" (footer keys, engine KEYS not labels, date-only `data_through`, one `data_source` per engine), "AC9" (never-run project: `data_through` and `live_capture_ratio` null, not "now"), "AC10" (export envelope and the CSV artifact repeat the footer); tests/track-e-parity.test.ts "AC11" (share tokens, mint, revoke, views, themes, portal session keys); tests/portal-gate.test.tsx "AC20" (session 200 `{expires_at}`, revoked 401 token_revoked, unknown 401 unauthenticated, email required 400 with `details.issues`, wrong domain = wrong password) |
| Honesty: methodology travels with the number; absent is not 0 | MethodologyFooterView is the single renderer: "AC1" (all six fields plus each engine's data source), "AC2" (null date and ratio are an em dash, never a date, 0% or n/a), "AC3" (mixed named, custom weights disclosed), "AC4" (loading skeleton; unavailable said out loud), "AC5" (survives `hide_nominara_brand`; only the brand line goes), "AC6" (a missing footer in the portal is announced instead of silently omitted), "AC7" (neither PortalFrame nor ReportPreview re-types the footer text) |
| Each touched screen keeps its async states and keyboard path | Footer: loading/unavailable/loaded ("AC4"). Portal gate: "AC12"-"AC16" (neutral page, email prompt, wrong password, 429 with minutes from `retry_after_ms`, 503 not mistaken for an expired link), "AC17"-"AC19" (revoked while open -> neutral page, expired session -> back to the gate, 503 on the read -> Retry). The gate is a native form (Enter submits; labels on every field) |
| Portal bundle still has no non-GET method | No portal-reachable module gained a mutation: PortalFrame now imports components/reports/MethodologyFooterView (engines, format, States only). tests/guards.test.ts passes. `build:portal` itself could NOT be run: `next build` stops at typecheck on the fe lane's files |
| typecheck, lint and full test:e2e pass (stub on a private port, never 3199/3000) | lint exit 0; **full `playwright test` 9 passed, exit 0 twice** against `next dev -p 3178` in demo mode (includes the existing portal journey); typecheck fails only in the fe lane's 3 files (below) |
| Against the real API: mint -> open /r/{secret} -> password -> tabs -> revoke -> neutral page | **Not run**: needs a running real API; collected in NEW-A-17. Two defects this change fixed that only show against the real API's answers: the portal read `details.email_required` (a demo-only field; the API sends `details.issues`) and treated every error on the overview as an expired link |

## Stated plainly

- **Theme editor and share dialog/list/views**: they were already on the typed client. This change added a key-parity test of the demo against the generated types (AC11), found no drift, and changed no component. The reports-export button path, the share dialog and the theme editor were not re-reviewed against `ui-ux-guidelines.md` §12 in this change; no Playwright journey was added for them.
- **PDF font / branding**: the footer text in the real PDF is drawn by the API (Helvetica until the API bundles Inter); the app only shows the footer view.
- `scoring_version` is read from the footer itself (the contract carries it); an earlier note that it would have to come from `meta` was wrong.
- Visual regression and axe were not run (neither exists in this repo's e2e yet).

## Gates

- `pnpm lint` — exit 0.
- `pnpm vitest run` — 146 passed, 2 failed (tests/contract-derivation.test.ts: the 7 remaining duplicates are workspaces/{id}, invitation delete, task create/complete/events/comments and command/parse — the fe lane's), exit 1.
- `playwright test` (all 9 specs, port 3178) — 9 passed, exit 0, run twice.
- `pnpm typecheck` / `next build` — exit 2: 3 errors, all in the fe lane's files (components/overview/VisibilityPanel.tsx, components/prompts/PromptsSection.tsx, lib/demo/data.ts); none in a file this lane touched.
