# Nominara — product UI (app-fnt-dev)

The Nominara product UI, built from scratch against the dev docs (`SaleQueCRM/Nominara-Dev-Docs`:
`page-inventory.md`, `ui-ux-guidelines.md`, `api-specification.md`, `plans-and-entitlements.md`,
`scoring-models.md`). Look and feel follows the ZeroRank style: slate neutrals, indigo, Geist.

**In scope:** every route in the page inventory — sign in / sign up and onboarding, the Command
Center, Action Items, all ten project sections (Overview, Prompts, Competitors, Sources, GEO
Insights, AUX, Action Plan, Attribution, Reports), the six Tools with their shared history, the eight
Settings screens, and the read-only client portal at `/r/{token}`. The marketing site is a separate
repository and is not part of this app.

## Run it

```bash
nvm use                       # Node 24 (.nvmrc)
corepack enable               # pnpm 11.17, pinned in package.json
# nominara-api must be cloned next to this repo — @nominara/client is file:../nominara-api/client
(cd ../nominara-api && pnpm install --frozen-lockfile && pnpm client:generate && pnpm --dir client build)
pnpm install
pnpm dev                      # http://localhost:3000 — demo data by default
```

Sign in with a passkey, or with `demo@nominara.test` and any 8-digit code, to open the seeded
Apex Marketing Group workspace (Business plan, three projects). Use **Sign up** to walk through
onboarding with a fresh account. Restart `pnpm dev` to reset the demo.

**Re-running e2e.** `playwright.config.ts` reuses a server that is already listening (or `E2E_BASE_URL`), but the specs mutate the demo's
in-memory state (a scheduled downgrade, completed tasks, a connected property) and nothing resets it. A second run against the same
server process therefore fails up front, in `e2e/global-setup.ts` and the pixel spec, with "restart the demo server (pnpm dev resets the
demo)". Restart the server before every full run, with `NOMINARA_DEMO_NOW=2026-10-27T12:00:00Z`. A run of only the pixel spec does not
mark the server used. The marker is `$TMPDIR/nominara-e2e-server-used.json`.

Against a real API, one command (Docker running, nominara-api cloned next to this repo):

```bash
pnpm dev:stack   # nominara-api `pnpm dev:up` (generated .env, compose, three seeded tenants),
                 # builds @nominara/client, writes .env.local for api mode, starts next dev
```

Sign in with email OTP as `owner-starter@nominara.test`, `owner-growth@nominara.test` or
`owner-business@nominara.test`; the code is in `docker compose logs api` (run in `../nominara-api`).
Or by hand: set `NEXT_PUBLIC_NOMINARA_DATA=api`, `NOMINARA_API_URL` and
`NEXT_PUBLIC_NOMINARA_GATEWAY_URL` (see `.env.example` and `docs/runbooks/local-and-demo.md`).

## Checks

```bash
pnpm gate          # lint · typecheck · unit tests · production build
pnpm build:portal  # the portal target (svc-portal) → .next-portal/, compiles ONLY /r/{token}
pnpm start:portal  # serves that build on :3001 — point it at a real API (demo data lives per process)
pnpm test:e2e      # Playwright journeys (starts pnpm dev); run `pnpm exec playwright install chromium` once
```

### What the `@nominara/client` pin does and does not prove

`@nominara/client` is `file:../nominara-api/client` and `nominara.clientPin` is `0.0.0` on both sides, because the
step that derives a semver from the spec diff (STORY-023 AC6) has not landed. So a green install means "the file
resolved", **not** "the contract matches". What actually holds the line today is `pnpm typecheck` (response types and
`REALTIME_EVENT_HANDLERS satisfies Record<RealtimeEventName, …>` are derived from the client) and
`tests/realtime-map-exhaustive.test.ts` (the map and the socket subscriptions hold exactly the published events).
A drifted API with an un-rebuilt `nominara-api/client/dist` passes both; rebuild the client when the API changes.

## How it is put together

| Path | What |
|---|---|
| `lib/api/` | One `"use server"` module per resource. **Every call goes through the generated `@nominara/client`**; response types are derived from it in `contract.ts`, never hand-written. `pending.ts` holds the few documented endpoints the API does not serve yet. |
| `lib/api/transport.ts` | Server-only. Forwards the browser's cookies to the API (cookie-only `__Host-` sessions, no CORS). In demo mode the same typed client is handed the in-memory backend as its `fetch`. |
| `app/api/auth/[...path]` | The auth cookie-exchange proxy (plus workspace switch and the portal session). |
| `app/api/stream/tools/[tool]` | The SSE relay for capture-backed tools — streams cannot go through a server action. Same cookie forwarding as the auth proxy. |
| `lib/demo/` | The demo backend — documented endpoints, envelopes, error codes, wallet headers and realtime events, typed against the same contract. Delete-safe: nothing else imports it except the transport. |
| `lib/copy/metrics.ts` | Single source for every metric label, definition and caveat. |
| `lib/credits/` | The credit schedule constant and the escalation thresholds. Deep-scan prices come from entitlements. |
| `lib/plans/snapshot.ts` | Build-time snapshot of the plan matrix, for plan cards and "requires the X plan" gates only. |
| `lib/query/` | Query keys (workspace-scoped), the staleTime table, the realtime event → cache-key map. |
| `lib/charts/` | The uPlot Growth Map wrapper — the only file that calls uPlot. |
| `components/metrics` | Honesty primitives: `Delta` (no arrow below n=30), `SentimentPill` (colour + glyph + word), `MetricLabel` (definition popover). |

See `docs/doc-coverage.md` for every requirement ID and its status, and `docs/api-gaps.md` for
what the frontend needs from nominara-api.
