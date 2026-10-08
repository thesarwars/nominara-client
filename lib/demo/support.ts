/**
 * DEMO ONLY. Stands in for the ops CLI (`support:grant`) — the ONLY writer of support grants. The
 * product has no HTTP route that creates one, so neither does the demo's /v1 surface: this is reached
 * from tests directly and from the demo-only /api/demo/support-grant handler that e2e uses.
 * TTL is capped at four hours, as the schema's ck_support_ttl_max does.
 */
import { state } from "./state";

export const MAX_GRANT_MINUTES = 4 * 60;

export function grantSupportAccess(wsId: string, opts: { scope?: "metadata" | "findings" | "full"; allow_write?: boolean; ticket_ref?: string; justification?: string; ttl_minutes?: number }): void {
  const s = state();
  const now = Date.now();
  const ttl = Math.min(opts.ttl_minutes ?? 60, MAX_GRANT_MINUTES);
  const rows = s.supportGrants.get(wsId) ?? [];
  rows.push({
    id: crypto.randomUUID(),
    scope: opts.scope ?? "findings",
    allow_write: opts.allow_write ?? false,
    ticket_ref: opts.ticket_ref ?? "SUP-0000",
    justification: opts.justification ?? "Demo support grant",
    expires_at: new Date(now + ttl * 60_000).toISOString(),
    created_at: new Date(now).toISOString(),
    revoked_at: null,
  });
  s.supportGrants.set(wsId, rows);
}

/** Test hygiene for e2e: the demo workspace is shared across specs, so a spec that grants must also clear. */
export function clearSupportAccess(wsId: string): void {
  state().supportGrants.delete(wsId);
}
