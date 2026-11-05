# STORY-095 evidence

Wired to the typed client (pinned to the STORY-079 build): GET /v1/tools/runs, GET|PATCH /v1/tools/runs/{id}, POST .../convert, GET /v1/tools/visibility-scan/estimate.
The scan itself is SSE (api-specification section 9): the generated client types only its terminal event, so it runs through the /api/stream relay with the wire shapes declared locally in lib/tools/scan-wire.ts.

Still on the demo allow-list (no API route): prompt-research discover/keep/run, competitor-finder, aux-audit, schema-builder (fetched-page path), compare-runs.
No funnel-event ingestion endpoint exists: lib/tools/funnel.ts emits in-process only.
The wallet has no daily-counter field: the pre-run "Daily scans N of M" shows only where the demo wallet carries `daily_lookups`; on the API it appears when the 429 details arrive.

Doc notes: STORY-095 status check table is stale (launcher gate, expired row, refund, funnel now built); no tool plan gate exists in plans-and-entitlements, so the disabled-tile path is test-only.
Pixel baselines for /tools, /tools/visibility-scan, /tools/aux-audit, /tools/compare-runs differ by intent and were NOT rebaselined.
