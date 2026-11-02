# STORY-090 Overview parity — evidence (2026-11-02)

Tests: `tests/story-090-overview.test.tsx` (19 tests; 2 were red before the SchedulePanel change and the test fix, log `plans-7day/logs/090-red.log`).
Scenarios covered there: 1, 2, 3, 4, 6, 9, 10, 15, 16, 17, 19 (and the "same work as a scheduled run" copy). Already covered elsewhere: 5 and 8 (shell-chrome, shell-filters), 12 (e2e/growth-map-visual), 13 (growth-map-066).

Change: SchedulePanel no longer says "N more this cycle". N is wallet / price (the estimate's `scans_affordable`), not a plan quota; it now reads "covers N deep scan(s)".

## Not built (missing contract, not invented)
- Custom range (AC7, scenario 7): `GET /v1/projects/{id}/scorecards` takes no query at all in the generated client and `GET /v1/projects/{id}/growth-map` takes only timeframe (24h..365d), entities, engines, granularity. Needs `from` and `to` (ISO dates, bounded server-side by `retention.rollups_days`, 400 with a reason when out of range).
- Per-project engine health (pip + filter bar): needs e.g. `GET /v1/projects/{id}/engine-health` returning `{ engine_key, state: healthy|delayed|degraded, since }[]`; today degraded is workspace-wide (`/v1/engines/status`) plus realtime.
- Remaining deep scans this cycle as a plan quota: no field on wallet/estimate (`scan.runs_per_cycle` is the scheduled cadence, not a manual cap).
- Topic-cluster multi-select: analytics queries reject `topics` (NEW-A-14).
- Growth Map render budget and canvas visual-regression extension: no perf harness.
- Scenario 18 (identical rollups, manual vs scheduled): needs real engine adapters beyond Gemini ("needs client key"); untested, not proven.

## Pre-existing failure, not from this change
`design-literal-sweep-visual` fails 7 routes (/, settings/team, trust, billing, whitelabel, p/stripe-payments/overview, competitors) on unmodified main as well (log `plans-7day/logs/090-e2e-baseline-pixels.log`). No baseline was touched.

## Doc changes needed (docs repo)
- STORY-090 status: update the table (tests now exist for the Partial rows listed above).
- `cadenceLabel` buckets 4-7 runs as "weekly" and 8-27 as "twice weekly", but the delivery note says a non-integer interval must be shown as runs per 30-day cycle (4 runs = every 7.5 days; 12 runs is not "twice weekly"). Left unchanged: it is a copy decision and moves the Overview pixel baseline.
