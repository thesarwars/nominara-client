# NEW-A-9 — deep scan flow against the real lifecycle (checkpoint 2)

## Commits

`01d9d8a` test(client): NEW-A-9 checkpoint-2 — new tests only (`tests/deep-scan-headers.test.ts`, `tests/deep-scan-wire.test.tsx`). Earlier: `b5fdc1f` (RED, 13 of 16 failed, exit 1) and `dc540a2` (the implementation).

## RED

There is no new RED run: checkpoint 2 found test gaps, not code defects, so the new tests pass on the existing code. Their power is shown by four mutations, each of which fails the suite (exit 1): offer Undo for every estimate (`action: true ? ...`, fails "a scan confirmed through the modal gets no Undo action"), drop `X-Nominara-Confirmed-Credits` (fails the header test), do not re-read the estimate after a 409 (fails the price-changed test), and a fixed `Idempotency-Key` (fails 2).

## Acceptance criteria (track-plans.json NEW-A-9)

| # | Criterion | Proof |
|---|---|---|
| 1 | Gemini-only business workspace in api mode: estimate shows flat price and forecast; confirm sends `Idempotency-Key` and `X-Nominara-Confirmed-Credits`; progress by gateway event or polling | Headers: `tests/deep-scan-headers.test.ts` > "triggerDeepScan sends Idempotency-Key and X-Nominara-Confirmed-Credits with the figure shown" and "a retry that passes its key reuses it; two fresh scans never share one" (real `lib/api/tracking.ts` over a recording client). Flat price and forecast: `tests/deep-scan.test.tsx`. Polling fallback: `RunStatus` refetches every 4 s when no live event. **The api-mode run on a gemini-only workspace, and progress by gateway event, need a running real API: NEW-A-17.** |
| 2 | Undo only when `estimate.confirmation.required` is false; a seeded scan above the threshold shows the modal, not undo | `tests/deep-scan.test.tsx` > "a confirmation-required scan (above threshold) shows the modal, not undo"; `tests/deep-scan-wire.test.tsx` > "NEW-A-9 AC2: a scan confirmed through the modal gets no Undo action, and no Undo button renders" (the previously surviving mutation). Success path of undo: "a successful undo states the refunded figure". |
| 3 | Cancelling mid-run drains queued cells and shows `canceled` | UI: `tests/deep-scan.test.tsx` > "a running scan has a Cancel button that calls cancelRun and shows canceled", "a refused cancel (409) is reported"; demo: "cancel returns the run with status canceled". **Queued cells draining is the API's job and needs a running real API: NEW-A-17.** |
| 4 | 402, 409 (price changed) and 422 each render their own state; the keyboard path completes the whole flow | 402 and 422: `tests/deep-scan.test.tsx` ("402 keeps its own purchase state", the two 422 reasons and "read differently"). 409: `tests/deep-scan-wire.test.tsx` > "the modal re-opens with the old and new figures, and confirming sends the NEW figure". Keyboard: > "Enter on the trigger opens the modal, Tab reaches Confirm, Enter starts the scan; focus never leaves the dialog", "below the threshold, Enter starts it and the Undo is reachable and operable by keyboard", "Cancel scan is operable by keyboard and the run reads cancelled". An axe pass and a Playwright keyboard journey for this flow were **not run** (no spec exists). |

## Gates at tip `0ccad49`

`pnpm lint` 0 · `pnpm typecheck` 0 · `pnpm test` 0 (27 files, 148 tests) · `pnpm build` 0 · `pnpm gate` 0 · Playwright demo journeys 0 (7 passed; the existing Overview journey covers the modal before any spend).
