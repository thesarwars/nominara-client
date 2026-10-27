# Runbook — local development

Everything runs on localhost. Work lands on `main` through a pull request.

| What | Port | Started by |
|---|---|---|
| App | 3000 | `pnpm dev` |
| nominara-api HTTP API | 4000 | `pnpm dev:stack` here, or `pnpm dev:up` in `../nominara-api` |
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

One command (STORY-004), with Docker running and nominara-api cloned at `../nominara-api`
(`NOMINARA_API_DIR` overrides the path):

```bash
pnpm dev:stack            # flags passed to the API: --no-build, --reset
```

It runs `pnpm dev:up` in nominara-api (installs, writes `.env` with locally generated secrets and no
vendor credentials, `docker compose up`, waits for `/health/ready`, seeds three synthetic tenants),
regenerates and builds `@nominara/client`, installs here (re-copying the client with `--force` only when
the installed copy differs from the fresh build), writes the three api-mode keys into `.env.local`
(other lines are kept), and starts `next dev`. Ports follow the API stack: `API_PORT` /
`GATEWAY_HOST_PORT` from the shell, else nominara-api's `.env`, else 4000 / 3001.

Seeded sign-ins (email OTP; the code is printed by `docker compose logs api` in `../nominara-api`):

| Email | Workspace | Plan |
|---|---|---|
| `owner-starter@nominara.test` | Synthetic Starter Co | starter |
| `owner-growth@nominara.test` | Synthetic Growth Co | growth |
| `owner-business@nominara.test` | Synthetic Business Co | business |

Start over: `pnpm dev:stack --reset` (drops, re-migrates and re-seeds the API database).

By hand, the same steps:

```bash
cd ../nominara-api && pnpm dev:up             # or: cp .env.example .env (fill REPLACE_…), docker compose up -d --build
pnpm client:generate && pnpm --dir client build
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
