# STORY-076a (frontend half) — evidence

Lane: 7day/fe-2, repo nominara-app. API half: lane d-billing (credit-pack catalog, purchase through Stripe Checkout, credits only on the verified webhook).
Client in use: the one linked from api-wt-int at integration/7day f201f35 (`GET /v1/billing/credit-packs`, `POST /v1/billing/credit-packs/{key}/purchase`).

RED commit: aab026b — 11 of 11 failing, exit 1 (tests/credit-packs.test.tsx against skeleton modules, so each failure is an assertion, not a missing import).

## Acceptance criteria (frontendChanges + the API criteria that reach the UI)

| Criterion | Proof (tests/credit-packs.test.tsx unless stated) |
|---|---|
| purchasePack redirects to checkout_url | "STORY-076a FE AC2" (navigates to the URL the API returned, calls purchasePack with the pack key) |
| Remove the "<n> credits added" toast | "AC2" asserts no toast containing "added"; the old `onSuccess` toast is deleted from BillingSettings.tsx |
| Return state: credits arrive when Stripe confirms | "AC3" |
| Polls the wallet after return; credits claimed only once the wallet shows them | "AC4" (balance 100, 100, then 1100: "1,000 credits added" appears only on the third read), "AC7" (pure `settlement()`: landed only at available >= baseline + credits; slow after 3 min) |
| Wallet is not polled otherwise (NFR-UI-09, asserted idle) | "AC5" (no getWallet call on an idle mount), "AC6" (cancel does not poll) |
| Cancel says no charge was made | "AC6" |
| Packs list renders display_name from the server | "AC1" |
| API return URL `/settings/plan?credit_pack=...` lands where the wallet is | "AC8" (`packReturnRedirect`, only the two known values pass), wired in app/(dashboard)/settings/[section]/page.tsx |
| Refused purchase (403 feature_not_in_plan) names the reason, does not navigate | "AC2b" |
| Four async states on the packs list (loading skeleton, empty, error with retry) | "AC9" (partial is not applicable: the list is one payload) |
| Demo purchase route returns pending + stub URL; wallet unchanged until settlement | "AC10" (status pending, no `credits` field, wallet headers and GET wallet unchanged, then +1000 after the settle delay) |
| STORY-076 AC1 tier filter / AC2 pending row / AC3 settlement / AC5 daily cap / idempotency / rate limit | API half (d-billing); not a frontend criterion. The UI sends `Idempotency-Key` (lib/api/settings.ts purchasePack). |

## Not met this week, stated plainly

- Running against the real API with Stripe sandbox (redirect to a real Checkout page, return, credit lands from the real webhook): needs a running real API; collected in NEW-A-17.
- Browser flow against the demo stub: e2e/credit-pack.spec.ts — **run**, 1 passed (Buy -> return URL -> status says the credits arrive when Stripe confirms -> "1,000 credits added" only after the wallet shows +1000), port 3178. A keyboard-only path was not separately scripted.
- Visual regression: not applicable (no shape-carrying visual added).
- The `credit_pack` return lands on `/settings/billing` only because the API names `/settings/plan` as its return path. If the API changes its return URL, `packReturnRedirect` is the single place to follow.
- `settlement()` infers "landed" from the balance rising by the pack's credits. A concurrent debit during the wait can delay the message; it can never produce a false "added" (a debit lowers the balance). Reported as a known limitation.

## Gates (this change)

- `pnpm lint` — exit 0.
- `pnpm vitest run tests/credit-packs.test.tsx` — 11 passed, exit 0.
- `pnpm vitest run` — 103 passed, 2 failed, exit 1. The 2 failures are tests/contract-derivation.test.ts (NEW-A-1, fe lane) and pre-date this change; this change removes the credit-pack duplicates from that list.
- `pnpm typecheck` — exit 2 with the 3 errors in VisibilityPanel.tsx, PromptsSection.tsx and lib/demo/data.ts, which are the fe lane's files and untouched here. No error in any file this change touches.
