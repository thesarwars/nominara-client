# NEW-A-14 AC3, frontend half — analytics stops sending topics; the topic filter is hidden

Lane: 7day/fe-4a, repo nominara-app. API half: lane a (GET growth-map gains `engines`).
RED commit: fa3a60a (tests/fe4a-wire.test.ts "NEW-A-14 AC3: scorecards and growth-map queries carry no topics key", failing, exit 1). Fix commit: cfb3346 (shared with NEW-A-1 fe-4a; the two share Overview.tsx).

## Acceptance criterion (frontend half): lib/api/analytics.ts stops sending topics; hide the topic filter

| Part | Proof |
|---|---|
| getScorecards and getGrowthMap send only timeframe and engines (growth-map also entities, granularity); `topics` is gone from `AnalyticsQuery` | tests/fe4a-wire.test.ts "NEW-A-14 AC3: scorecards and growth-map queries carry no topics key even when the caller's filter holds topics" |
| The filter bar has no topic control and its help text no longer says topics apply | tests/fe4a-ui.test.tsx "NEW-A-14 AC3: the filter bar offers timeframe and engines, and no topic control" |
| A topic change can no longer refetch scorecards (the query key and `q` built in Overview and Reports drop topics) | components/overview/Overview.tsx, components/reports/ReportsSection.tsx (no dedicated test) |

## Stated plainly

- `useFilterStore` still holds `topics` and the URL echo still reads/writes `?topics=`; the Prompts section filters its matrix on it client-side with its own chips, which still works. Only the shared bar control and the API parameter are gone. Re-adding the control when STORY-047 lands is the reverse edit.
- The "picking an engine filter never yields a 400" half of AC3 needs the API's growth-map `engines` support running; not checked against a real API here.
- Not run: Playwright/axe/visual regression (ports forbidden for this lane).

## Gates (cfb3346)

Same as docs/plans/evidence/NEW-A-1-FE4A.md: lint 0, typecheck 0, test 245 passed / 1 failed (other lanes' contract-derivation entries), build 0.
