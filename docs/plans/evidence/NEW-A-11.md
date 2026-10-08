# NEW-A-11 — Command Center and action items on real data (checkpoint 2)

## Commits

Unchanged this round: `dd64893` (RED) and `fcf3419` (implementation). The checkpoint-2 failure is one criterion that the frontend cannot meet.

## Acceptance criteria (track-plans.json NEW-A-11)

| # | Criterion | Proof |
|---|---|---|
| 1 | Seeded and real projects render in api mode with no call to `/workspaces/{id}/summary` | `tests/command-center-real-data.test.tsx` > "the summary is composed from GET /v1/projects, never fetched from /summary" (follows the cursor, the mocked client never sees `/summary`). A live api-mode run: NEW-A-17. |
| 2 | Every action item's primary action navigates to the right target for all four kinds | `diagnose`, `copy_patch`, `open_task`: `tests/action-items.test.tsx`. **`open_playbook` is NOT met, and cannot be from the frontend.** The contract's target is a playbook slug; the only playbook route is `GET /v1/projects/{id}/sources/{domain}/playbook`, keyed by domain, and no response maps a slug to a domain. The link lands on the project's Sources section (tested). Needs the API to put the domain on `primary_action`, or add a slug-keyed route. Recorded in `docs/api-gaps.md`. |
| 3 | `demo_seeded` projects show the Demo badge; a null severity shows "Unrated" | `tests/command-center-real-data.test.tsx` (Demo badge in grid and list), `tests/action-items.test.tsx` (Unrated). The Plan screen's severity badge now also shows "UNRATED" for a null severity (`tests/contract-migration.test.ts`, severity stays null). |
| 4 | Empty state and error state are both rendered | `tests/command-center-real-data.test.tsx` (no projects, error), `tests/action-items.test.tsx` (empty); 503 and unreachable: `tests/async-states-503.test.tsx` covers the Overview, Prompts, Plan and run status screens. |

## Gates at tip `0ccad49`

`pnpm lint` 0 · `pnpm typecheck` 0 · `pnpm test` 0 (27 files, 148 tests) · `pnpm build` 0 · `pnpm gate` 0 · Playwright demo journeys 0 (7 passed; "Command Center: health strip" included).
