# NEW-D-4 (frontend half) — API keys: create (step-up, secret shown once), list, revoke

Lane: 7day/fe-2, repo nominara-app. API half: lane d-admin (`GET/POST /v1/api-keys`, `DELETE /v1/api-keys/{id}`), merged at integration/7day f201f35.

RED commit: 68a46a9 — 15 of 15 failing, exit 1 (tests/api-keys.test.tsx against skeleton modules; typecheck of the test file is also red there because the wrappers still had the pre-contract types, which is the contract-first gap this change closes).
One test-scoping defect was fixed after the first GREEN run: AC1 looked up "read-only" document-wide and matched the Access select's option too; it is now scoped to the key's row. No assertion was weakened.
One untouched test changed for a stated reason: tests/settings-portal.test.ts posted `{label}` and read `key.prefix` (the pre-contract demo shape). The contract is `{name, permissions}` / `key_prefix`, so the demo and that test now follow the contract.

## Acceptance criteria (frontendChanges)

| Criterion | Proof (tests/api-keys.test.tsx) |
|---|---|
| Fields renamed to the contract (name, key_prefix, permissions) | "AC1" (list), "AC12" (demo rows), type `ApiKey` derived from the client in lib/api/contract.ts (pending.ts copy deleted) |
| Revoke is soft and idempotent; a revoked key shows "Revoked <date>" in words and cannot be revoked again | "AC2", "AC12" (DELETE returns the key with `revoked_at`) |
| POST body is `{name, permissions}`; least privilege by default | "AC3" (default = the API's own read-only default), "AC4" (scan preset adds only `tracking:trigger`, nothing billing/member/apikey) |
| Handle 401 step_up_required by running a step-up flow and retrying | "AC5" (dialog, email code, verify, workspace switched back, create retried exactly once, secret shown), "AC6" (a wrong code keeps the dialog open with the server's reason; no retry) |
| Creation dialog states the secret is never shown again; secret appears once | "AC3" (notice text; after Done the secret is gone from the DOM), "AC12" (never in the list) |
| Manager, analyst and viewer do not see armed controls | "AC7" (x3 roles: Create and Revoke disabled, reason names owner or admin), "AC8" (admin has both armed) |
| api.keys_max respected; plan gate names the plan | "AC9" (count excludes revoked keys; Create disabled at the limit), "AC10" (disabled control naming the plan) |
| Four async states | "AC11" (skeleton, empty "No API keys yet", error with retry); partial does not apply (one payload) |
| Demo backend matches the contract incl. step-up | "AC12", "AC13" (401 step_up_required with `details.methods` when the session's last strong authentication is older than five minutes) |

## Stated plainly

- **There was no existing step-up flow in this app**, although the plan says "run the existing step-up flow". I built one (components/settings/StepUpDialog.tsx): email code through the existing `/api/auth` proxy, plus a passkey button when `webauthn` is among `details.methods`. The OTP verify mints a new session that starts on no workspace, so the dialog switches it back with `switch/<workspace>` before the retry (asserted in AC5). The passkey path reuses `passkeyCeremony` and is not covered by a test (the browser ceremony cannot run in jsdom).
- Revoke can also meet `step_up_required` if the API ever gates it; today only create is gated. The UI says so with a toast rather than silently failing; it does not open the dialog for revoke. Not tested.
- Against the real API (create over HTTP with `__Host-` cookies, real OTP step-up, the 401 retry on the wire): needs a running real API, collected in NEW-A-17.
- No Playwright keyboard journey was run in this change; the dialogs are Radix (focus trap, Escape), the form is a native form.
- AC2 of the API story (secret absent from logs) and AC7 (no PR) are API-lane concerns.

## Gates

- `pnpm lint` — exit 0.
- `pnpm vitest run tests/api-keys.test.tsx` — 15 passed, exit 0.
- `pnpm vitest run` — 118 passed, 2 failed (tests/contract-derivation.test.ts, fe lane's NEW-A-1 guard; the duplicates this change removes no longer appear in it), exit 1.
- `pnpm typecheck` — exit 2 solely from VisibilityPanel.tsx, PromptsSection.tsx and lib/demo/data.ts (the fe lane's files, untouched).
