# NEW-A-6 — api-mode switch: refresh, switch/logout, async states (checkpoint 2)

## Commits

| Commit | What |
|---|---|
| `7aeeefc` | RED: `tests/async-states-503.test.tsx` |
| `605e53c` | GREEN: `RunStatus` skeleton + error with Retry; `tests/workspace-switch-cache.test.tsx` |

## RED

`7aeeefc`: `pnpm vitest run tests/async-states-503.test.tsx` exit 1, **3 failed, 9 passed**. `RunStatus` returned `null` while loading and on error (a blank panel, against NFR-UI-05). Failing: "Deep scan status ends in an error state with Retry" (503 and unreachable) and "Deep scan status shows a skeleton, not a blank panel".

## Acceptance criteria (track-plans.json NEW-A-6)

| # | Criterion | Proof |
|---|---|---|
| 1 | OTP sign-in in api mode lands on the dashboard with `__Host-` cookies | **Needs a running real API: collected in NEW-A-17.** Unit-level cookie handling stays covered by `tests/proxy-session.test.ts`. |
| 2 | After the access TTL the next navigation refreshes silently; 20 concurrent requests trigger exactly one `/auth/refresh` | `tests/session-refresh.test.ts` and `tests/proxy-session.test.ts` (single-flight, 20 concurrent; from checkpoint 1, still passing in the 148). Live run: NEW-A-17. |
| 3 | Workspace switch and logout work against the real API | Real API: NEW-A-17. Interface-layer part now proven: `tests/workspace-switch-cache.test.tsx` > "after a successful switch the cache holds nothing" (4 cached rows of workspace w1 -> 0, including `projects`, `wallet`, `ledger`, `tasks`), "a refused switch (403) reports false and does not pretend to have switched", "logout clears the cache too", "the switch asks the BFF for the new workspace by id, with POST". Mutations: removing `qc.clear()` in the switch and in logout each fail one test. |
| 4 | Gateway URL unset: realtime falls back to polling and shows "polling" | From checkpoint 1 (unchanged, passing). |
| 5 | Every Track A screen renders loading, empty, error and degraded states on 503 or unreachable | `tests/async-states-503.test.tsx`, the real data wrappers over a transport answering 503 or throwing: Overview, Prompts, Plan and Deep scan status each end in `role="alert"` with a Retry that asks the same endpoint again (8 tests), and each shows a skeleton, not a blank panel, while unanswered (4 tests). Command Center and Action Items: `tests/command-center-real-data.test.tsx`, `tests/action-items.test.tsx`. Mutations: dropping the Retry handler in Overview, Prompts and Plan each fail 2 tests. The empty state per screen is covered by each section's own tests; a run against a real API returning 503 is NEW-A-17. |

## Gates at tip `0ccad49`

`pnpm lint` 0 · `pnpm typecheck` 0 · `pnpm test` 0 (27 files, 148 tests) · `pnpm build` 0 · `pnpm gate` 0 · Playwright (demo, :4150) 0, 7 passed. Axe and visual regression: not run.
