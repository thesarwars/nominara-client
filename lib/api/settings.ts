"use server";

import type { Addon, AddonChange, AuditEvent, AuditLogQuery, AddonKind, AgencyTheme, AgencyThemeBody, ApiKey, ApiResult, AutoTopup, AutoTopupBody, BillingUsage, Invoice, BillingPortalSession, CreatedApiKey, CreateApiKeyBody, CreditPack, CreditPackPurchase, Invitations, Ledger, LedgerQuery, MemberUpdated, OauthLinks, Passkeys, WorkspaceDetail, WorkspaceUpdated } from "./contract";
import type { CustomDomain, GscConnection } from "./pending";
import { client, idempotencyKey, params, pending, settle } from "./transport";

const MAX_CATALOG_PAGES = 20;

/** Follows `pagination.cursor_next` until the last page; a list that never ends is a degraded answer, not an endless loop. */
async function readAllPages<T>(page: (cursor: string | undefined) => Promise<ApiResult<T[]>>, endless: string): Promise<ApiResult<T[]>> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < MAX_CATALOG_PAGES; n++) {
    const r = await page(cursor);
    if (!r.ok) return r;
    all.push(...r.data);
    if (!r.pagination?.has_more || !r.pagination.cursor_next) return { ...r, data: all };
    cursor = r.pagination.cursor_next;
  }
  return { ok: false, status: 503, error: { code: "degraded", message: endless, request_id: "" }, wallet: null };
}

export async function getWorkspace(id: string): Promise<ApiResult<WorkspaceDetail>> {
  return settle((await client()).GET("/v1/workspaces/{id}", params({ id })));
}

/** Region is fixed at creation; only name and timezone change here. */
export async function updateWorkspace(id: string, body: { name?: string; timezone?: string }): Promise<ApiResult<WorkspaceUpdated>> {
  return settle((await client()).PATCH("/v1/workspaces/{id}", { ...params({ id }), body }));
}

/** One-way: typed confirmation, then a 30-day grace period (FR-SET-01). */
export async function deleteWorkspace(id: string, confirmSlug: string): Promise<ApiResult<WorkspaceDetail>> {
  return pending<WorkspaceDetail>("DELETE", `/workspaces/${id}`, { confirm_slug: confirmSlug });
}

export async function transferOwnership(id: string, toUserId: string): Promise<ApiResult<{ status: string; to_user_id: string; requested_at: string }>> {
  return pending("POST", `/workspaces/${id}/transfer-ownership`, { to_user_id: toUserId }, { "Idempotency-Key": idempotencyKey("transfer") });
}

export async function changeRole(memberId: string, role: "admin" | "manager" | "analyst" | "viewer"): Promise<ApiResult<MemberUpdated>> {
  return settle((await client()).PATCH("/v1/members/{id}", { ...params({ id: memberId }), body: { role } }));
}

export async function removeMember(memberId: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/members/{id}", params({ id: memberId })));
}

export async function listInvitations(workspaceId: string): Promise<ApiResult<Invitations>> {
  return settle((await client()).GET("/v1/workspaces/{id}/invitations", params({ id: workspaceId })));
}

export async function revokeInvitation(workspaceId: string, invitationId: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/workspaces/{id}/invitations/{invitationId}", params({ id: workspaceId, invitationId })));
}

/**
 * GET /v1/api-keys is a cursor envelope (NEW-D-1 AC3): read `data[]` and follow `pagination.cursor_next`.
 * The installed @nominara/client predates that and types no `cursor` query; the call is cast until the client
 * is regenerated. A reply with no `pagination` member (the pre-merge API) ends the loop after one page, so
 * both shapes read correctly until the merge. TODO(NEW-D-1 merge): drop the cast on regeneration.
 */
export async function listApiKeys(): Promise<ApiResult<ApiKey[]>> {
  return readAllPages<ApiKey>((cursor) => settle<ApiKey[]>(client().then((c) => c.GET("/v1/api-keys", params({}, { cursor }) as never))), "The API key list did not end.");
}

/** Needs a fresh step-up (401 step_up_required). The secret is in this response and nowhere else, ever. */
export async function createApiKey(body: CreateApiKeyBody): Promise<ApiResult<CreatedApiKey>> {
  return settle((await client()).POST("/v1/api-keys", { body, headers: { "Idempotency-Key": idempotencyKey("api-key") } }));
}

/** Soft, idempotent revoke: the key stays in the list, marked revoked. */
export async function revokeApiKey(id: string): Promise<ApiResult<ApiKey>> {
  return settle((await client()).DELETE("/v1/api-keys/{id}", params({ id })));
}

export async function listPasskeys(): Promise<ApiResult<Passkeys>> {
  return settle((await client()).GET("/v1/me/passkeys"));
}

export async function revokePasskey(id: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/me/passkeys/{id}", params({ id })));
}

export async function listOauthLinks(): Promise<ApiResult<OauthLinks>> {
  return settle((await client()).GET("/v1/me/oauth"));
}

export async function unlinkOauth(provider: "google" | "github" | "microsoft"): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/me/oauth/{provider}", params({ provider })));
}

/** One page of the audit log, newest first; `pagination.cursor_next` is the next page (the caller offers "load more"). */
export async function getAuditLog(q: Pick<AuditLogQuery, "category" | "actor_id" | "severity" | "cursor" | "limit">): Promise<ApiResult<AuditEvent[]>> {
  return settle((await client()).GET("/v1/audit-log", params({}, q as Record<string, string | undefined>)));
}

/** Answers "what spent my credits?" for every debit (FR-SET-05). */
export async function getLedger(q: Pick<LedgerQuery, "action" | "project_id" | "entry_type" | "from" | "to">): Promise<ApiResult<Ledger>> {
  return settle((await client()).GET("/v1/billing/wallet/ledger", params({}, q as Record<string, string | undefined>)));
}

/** The catalog is a cursor envelope: every page is read, so a pack is never silently dropped. */
export async function listCreditPacks(): Promise<ApiResult<CreditPack[]>> {
  const packs: CreditPack[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_CATALOG_PAGES; page++) {
    const r = await settle<CreditPack[]>((await client()).GET("/v1/billing/credit-packs", params({}, { cursor })));
    if (!r.ok) return r;
    packs.push(...r.data);
    if (!r.pagination?.has_more || !r.pagination.cursor_next) return { ...r, data: packs };
    cursor = r.pagination.cursor_next;
  }
  return { ok: false, status: 503, error: { code: "degraded", message: "The credit pack catalog did not end.", request_id: "" }, wallet: null };
}

/** Starts hosted Checkout. Pending until Stripe's webhook is verified: the response carries NO credits. */
export async function purchasePack(key: string): Promise<ApiResult<CreditPackPurchase>> {
  return settle((await client()).POST("/v1/billing/credit-packs/{key}/purchase", { ...params({ key }), body: {}, headers: { "Idempotency-Key": idempotencyKey("pack") } }));
}

/** The current config is `auto_topup` on GET /billing/wallet (the shell's wallet query); this saves it. */
export async function setAutoTopup(body: AutoTopupBody): Promise<ApiResult<AutoTopup>> {
  return settle((await client()).PUT("/v1/billing/wallet/auto-topup", { body }));
}

/** Every page of the invoice list is read (cursor envelope), so an invoice is never silently dropped. */
export async function listInvoices(): Promise<ApiResult<Invoice[]>> {
  return readAllPages<Invoice>((cursor) => settle<Invoice[]>(client().then((c) => c.GET("/v1/billing/invoices", params({}, { cursor })))), "The invoice list did not end.");
}

export async function listAddons(): Promise<ApiResult<Addon[]>> {
  return settle((await client()).GET("/v1/billing/addons"));
}

export async function getGsc(): Promise<ApiResult<GscConnection>> {
  return pending<GscConnection>("GET", "/integrations/gsc");
}

/** Read-only scope only; Nominara never requests write access (FR-GSC-01a). */
export async function connectGsc(): Promise<ApiResult<GscConnection>> {
  return pending<GscConnection>("POST", "/integrations/gsc/oauth/start", {});
}

export async function disconnectGsc(): Promise<ApiResult<null>> {
  return pending<null>("DELETE", "/integrations/gsc");
}

export async function saveTheme(body: AgencyThemeBody): Promise<ApiResult<AgencyTheme>> {
  return settle((await client()).PUT("/v1/agency/theme", { body }));
}

export async function listDomains(): Promise<ApiResult<CustomDomain[]>> {
  return pending<CustomDomain[]>("GET", "/agency/domains");
}

export async function addDomain(hostname: string): Promise<ApiResult<CustomDomain>> {
  return pending<CustomDomain>("POST", "/agency/domains", { hostname, purpose: "portal" });
}

/** Needs BOTH the CNAME and the TXT record (FR-AGY-01c). */
export async function verifyDomain(id: string): Promise<ApiResult<CustomDomain>> {
  return pending<CustomDomain>("POST", `/agency/domains/${id}/verify`, {});
}

export async function removeDomain(id: string): Promise<ApiResult<null>> {
  return pending<null>("DELETE", `/agency/domains/${id}`);
}

/** `quantity` is the number of units to ADD to what is held (the API adds on POST; removal is DELETE); the answer is 202 pending until billing reconciles. */
export async function addAddon(kind: AddonKind, quantity: number): Promise<ApiResult<AddonChange>> {
  return settle((await client()).POST("/v1/billing/addons", { body: { kind, quantity }, headers: { "Idempotency-Key": idempotencyKey("addon") } }));
}

/** Removes the whole add-on, scheduled for the period end; 202 pending. */
export async function removeAddon(kind: AddonKind): Promise<ApiResult<AddonChange>> {
  return settle((await client()).DELETE("/v1/billing/addons/{kind}", params({ kind })));
}

export async function getUsage(): Promise<ApiResult<BillingUsage>> {
  return settle((await client()).GET("/v1/billing/usage"));
}

/** The Stripe customer portal: plan changes, cards, cancellation. */
export async function openBillingPortal(): Promise<ApiResult<BillingPortalSession>> {
  return settle((await client()).POST("/v1/billing/portal-session", { body: {} }));
}
