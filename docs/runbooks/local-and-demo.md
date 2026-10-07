# Runbook — local development

Everything runs on localhost. Work lands on `main` through a pull request.

| What | Port | Started by |
|---|---|---|
| App | 3000 | `pnpm dev` |
| nominara-api HTTP API | 4000 | `docker compose up -d` in `../nominara-api` |
| nominara-api realtime gateway (`/rt`) | 3001 | same |

## 1. Toolchain and the API client

- Node 24 (`.nvmrc`), pnpm 11.17 through corepack (`package.json#packageManager`).
- `@nominara/client` is `file:../nominara-api/client`, so clone nominara-api next to this repo and
  build the client: `pnpm install --frozen-lockfile && pnpm client:generate && pnpm --dir client build`.
  Rebuild it whenever you pull new API contracts, then `pnpm install` here.

## 2. Demo mode (default)

`pnpm dev` with no env file. The app's server answers every call from `lib/demo/` (in memory,
reset by restarting). Realtime events arrive over `/api/demo/events` instead of the gateway.
Demo sign-in: `demo@nominara.test` + any 8 digits, or the passkey button.

## 3. Against a local nominara-api

```bash
cd ../nominara-api && cp .env.example .env    # fill the REPLACE_… values; OTP_DEV_LOG_CODES=true
docker compose up -d --build
cd ../app-fnt-dev && cp .env.example .env.local
```

In `.env.local`: `NEXT_PUBLIC_NOMINARA_DATA=api`, `NOMINARA_API_URL=http://localhost:4000`,
`NEXT_PUBLIC_NOMINARA_GATEWAY_URL=http://localhost:3001`. Open `http://localhost:3000`
(not 127.0.0.1 — the WebAuthn RP and realtime origin are `localhost`).

**Why there is no CORS:** the browser never calls `:4000`. Sign-in, refresh, logout and workspace
switching go through `app/api/auth/*`, which relays `Set-Cookie`; every other call is a Server
Action that forwards the cookies. Realtime connects to the gateway, which checks the origin.

Screens that use a pending endpoint (see `docs/api-gaps.md`) show their error state against a
real API until that endpoint exists.

## 4. Before every pull request

```bash
pnpm gate        # lint · typecheck · unit tests · build
pnpm test:e2e    # journeys against the demo backend
```

Commit identity: commits use the GitHub profile, never a personal name —
`elegantitltd <36812197+elegantitltd@users.noreply.github.com>`. Set it per repo once:
`git config user.name "elegantitltd" && git config user.email "36812197+elegantitltd@users.noreply.github.com"`.

Pull requests: one concern each; body with **What changed · How to verify · Rollout and rollback**.
Never commit `.env*` files or credentials.
