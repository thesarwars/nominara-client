# STORY-095 evidence

Wired to the typed client (pinned to the STORY-079 build): GET /v1/tools/runs, GET|PATCH /v1/tools/runs/{id}, POST .../convert, GET /v1/tools/visibility-scan/estimate.
The scan itself is SSE (api-specification section 9): the generated client types only its terminal event, so it runs through the /api/stream relay with the wire shapes declared locally in lib/tools/scan-wire.ts.

Still on the demo allow-list (no API route): prompt-research discover/keep/run, competitor-finder, aux-audit, schema-builder (fetched-page path), compare-runs.
No funnel-event ingestion endpoint exists: lib/tools/funnel.ts emits in-process only.
The wallet has no daily-counter field: the pre-run "Daily scans N of M" shows only where the demo wallet carries `daily_lookups`; on the API it appears when the 429 details arrive.

Doc notes: STORY-095 status check table is stale (launcher gate, expired row, refund, funnel now built); no tool plan gate exists in plans-and-entitlements, so the disabled-tile path is test-only.
Pixel baselines for /tools, /tools/visibility-scan, /tools/aux-audit, /tools/compare-runs differ by intent and were NOT rebaselined.

Review round 1 corrections:
- Disclaimers: only `sample_statement` is stored with the run (`result_json`). `not_tracked_note` and `did_not_check` are composed by the API at read time (src/lib/tools/presentation.ts), and `METRIC_COPY.scan_vs_tracked` is client copy, so an old run is shown with today's wording. Carry to the API: persist the presentation notes in `result_json` at write time.
- Red-first honesty: scenarios 11, 12, 20, 21, 23, 25 and 27 (and 9, 10 as far as their assertions go) are characterisation tests of behaviour that already existed, not red-first tests; 6 of 7 scan tests in s095-red.log fail in the shared setup. The genuine red-first tests are the "review 1" scenarios (logs/s095-r1-red.log).
- An unsettled terminal event (`settled:false`, `status:"running"`) keeps the streamed rows and the not-settled message; a stored run with `result` null and no expiry renders "still settling". API gap: `startRun` stores no result until the worker settles.
- The pre-run daily line comes from the `credits.lookups_per_day_max` entitlement; the used count still needs the API wallet to serve it.
- A stored nothing-captured scan states the full refund without a number: the run carries no refund figure (API follow-up: expose one).
- Merge order: api STORY-079 must be pushed, reviewed and merged first, then re-pin the dist to api main's build and rerun check:client-pin.
