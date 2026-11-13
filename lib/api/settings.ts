"use server";

import type { Addon, AddonChange, DowngradeKeep, DowngradeKeepBody, PlanChangeCancelled, PlanChangePreview, PlanChangeResult, PlanQuote, Subscription, AuditEvent, AuditLogQuery, AddonKind, AgencyThemeSaved, AgencyThemeBody, ThemeAssetUploaded, ThemeAssetUploadBody, ApiKey, ApiResult, AutoTopup, AutoTopupBody, BillingUsage, Invoice, BillingPortalSession, CreatedApiKey, CreateApiKeyBody, CreditPack, CreditPackPurchase, Invitations, Ledger, LedgerQuery, MemberUpdated, OauthLinks, OwnershipTransfer, Passkeys, RevokeOtherSessionsResult, MySession, RetentionExport, RetentionExportState, RetentionPurge, WorkspaceDeleted, WorkspaceDetail, WorkspaceUpdated } from "./contract";
import type { CustomDomain } from "./pending";
import { readAllPages } from "./paging";
import { client, idempotencyKey, params, pending, settle } from "./transport";

export async function getWorkspace(id: string): Promise<ApiResult<WorkspaceDetail>> {
  return settle((await client()).GET("/v1/workspaces/{id}", params({ id })));
}

/**
 * Region is fixed at creation; only name and timezone change here. The API refuses this PATCH without `If-Match`
 * (optimistic concurrency), so pass the `etag` from the `getWorkspace` (or previous update) result; a stale one is a 409.
 */
export async function updateWorkspace(id: string, body: { name?: string; timezone?: string }, etag?: string): Promise<ApiResult<WorkspaceUpdated>> {
  return settle((await client()).PATCH("/v1/workspaces/{id}", { ...params({ id }), body, ...(etag ? { headers: { "If-Match": etag } } : {}) }));
}

/**
 * One-way: typed confirmation, then a 30-day grace period (FR-SET-01). Owner only, fresh step-up (401 step_up_required, details.methods).
 * 202: the Stripe subscription is set to cancel at period end by a job after commit; no refund (decision 83a).
 */
export async function deleteWorkspace(id: string, confirmSlug: string): Promise<ApiResult<WorkspaceDeleted>> {
  return settle((await client()).DELETE("/v1/workspaces/{id}", { ...params({ id }), body: { confirm_slug: confirmSlug } }));
}

/**
 * Offers the workspace to an active admin (`recipient_id` is their user id). Nothing changes until they accept; the offer
 * lapses after 7 days (`expires_at`). Owner only, fresh step-up (401 step_up_required); refusals carry `details.reason`.
 */
export async function transferOwnership(id: string, recipientId: string): Promise<ApiResult<OwnershipTransfer>> {
  return settle((await client()).POST("/v1/workspaces/{id}/transfer-ownership", { ...params({ id }), body: { recipient_id: recipientId }, headers: { "Idempotency-Key": idempotencyKey("transfer") } }));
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

/** GET /v1/api-keys is a cursor envelope (NEW-D-1 AC3): `data[]`, every page followed. */
export async function listApiKeys(): Promise<ApiResult<ApiKey[]>> {
  return readAllPages<ApiKey>((cursor) => settle<ApiKey[]>(client().then((c) => c.GET("/v1/api-keys", params({}, { cursor })))), "The API key list did not end.");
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

/** The label is yours to name (1-100 characters); needs no step-up. 403 when the passkey is not the caller's. */
export async function renamePasskey(id: string, deviceLabel: string): Promise<ApiResult<null>> {
  return settle((await client()).PATCH("/v1/me/passkeys/{id}", { ...params({ id }), body: { device_label: deviceLabel } }));
}

export async function revokePasskey(id: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/me/passkeys/{id}", params({ id })));
}

/** Signs out every session except this one. Idempotent; needs a fresh step-up (401 step_up_required, details.methods). */
export async function revokeOtherSessions(): Promise<ApiResult<RevokeOtherSessionsResult>> {
  return settle((await client()).POST("/v1/me/sessions/revoke-others"));
}

/** STORY-096 AC4: the caller's own live sessions across every workspace, newest first; every page is read. No step-up. */
export async function listMySessions(): Promise<ApiResult<MySession[]>> {
  return readAllPages<MySession>((cursor) => settle<MySession[]>(client().then((c) => c.GET("/v1/me/sessions", params({}, { cursor })))), "The session list did not end.");
}

/**
 * STORY-096 AC7: ends ONE of the caller's own sessions. Fresh step-up (401 step_up_required, details.methods), checked before the
 * lookup. A session that is not yours and an unknown id are the same 404. Ending the CURRENT session signs this browser out.
 */
export async function revokeMySession(id: string): Promise<ApiResult<null>> {
  return settle((await client()).DELETE("/v1/me/sessions/{id}", params({ id })));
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
export async function getLedger(q: Pick<LedgerQuery, "action" | "project_id" | "actor_id" | "entry_type" | "from" | "to" | "cursor" | "limit">): Promise<ApiResult<Ledger>> {
  return settle((await client()).GET("/v1/billing/wallet/ledger", params({}, q as Record<string, string | undefined>)));
}

/** The catalog is a cursor envelope: every page is read, so a pack is never silently dropped. */
export async function listCreditPacks(): Promise<ApiResult<CreditPack[]>> {
  return readAllPages<CreditPack>((cursor) => settle<CreditPack[]>(client().then((c) => c.GET("/v1/billing/credit-packs", params({}, { cursor })))), "The credit pack catalog did not end.");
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

/** STORY-096 AC3: what a PENDING retention shortening will purge, per project (the notice email's content). All null when no deferral is in force. owner/admin (billing:read). */
export async function getRetentionPurge(): Promise<ApiResult<RetentionPurge>> {
  return settle((await client()).GET("/v1/billing/retention-purge"));
}

/** STORY-185: `available` only while a retention-shortening deferral is pending; `export` is the workspace's latest (or null). owner/admin (billing:read). */
export async function getRetentionExport(): Promise<ApiResult<RetentionExportState>> {
  return settle((await client()).GET("/v1/billing/retention-export"));
}

/**
 * STORY-185 (decision 100(c), (j)): builds ONE zip for the workspace, a folder per project. 202; always a background job; 0 credits.
 * Fresh step-up (401 step_up_required, details.methods). 409/422 precondition_unmet when no purge is pending. A ready, unexpired export for
 * the same scope is answered as it is; a superseded or failed one is not reused.
 */
export async function requestRetentionExport(): Promise<ApiResult<RetentionExport>> {
  return settle((await client()).POST("/v1/billing/retention-export", { body: {} }));
}

export async function listAddons(): Promise<ApiResult<Addon[]>> {
  return settle((await client()).GET("/v1/billing/addons"));
}

export async function saveTheme(body: AgencyThemeBody): Promise<ApiResult<AgencyThemeSaved>> {
  return settle((await client()).PUT("/v1/agency/theme", { body }));
}

/** STORY-097: POST /v1/themes/{id}/assets. The file travels as base64 in JSON; the API checks the bytes and answers with the served path. */
export async function uploadThemeAsset(themeId: string, body: ThemeAssetUploadBody): Promise<ApiResult<ThemeAssetUploaded>> {
  return settle((await client()).POST("/v1/themes/{id}/assets", { ...params({ id: themeId }), body }));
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

/** The subscription behind the workspace: `provider` says whether Stripe bills it, `pending_plan_change` a change not yet applied. */
export async function getSubscription(): Promise<ApiResult<Subscription>> {
  return settle((await client()).GET("/v1/billing/subscription"));
}

/** Charges nothing and changes nothing. A preview is a POST (audited, its own rate class); 409/422 carry `details.reason`. */
export async function previewPlanChange(planKey: string): Promise<ApiResult<PlanChangePreview>> {
  return settle((await client()).POST("/v1/billing/subscription/change/preview", { body: { plan_key: planKey } }));
}

/**
 * 202 pending: the plan changes only when billing confirms it. An upgrade echoes the preview's `quote` verbatim; a
 * downgrade has none (and the request has no interval). The caller MINTS `idempotencyKey` once per opened confirmation
 * and passes the same one on a retry; this wrapper never makes one of its own.
 */
export async function changePlan(planKey: string, quote: PlanQuote | null, idempotencyKey: string): Promise<ApiResult<PlanChangeResult>> {
  return settle((await client()).POST("/v1/billing/subscription/change", { body: quote ? { plan_key: planKey, quote } : { plan_key: planKey }, headers: { "Idempotency-Key": idempotencyKey } }));
}

/** Releases a scheduled downgrade. 409 `downgrade_already_effective` when it has already taken effect. */
export async function cancelPlanChange(): Promise<ApiResult<PlanChangeCancelled>> {
  return settle((await client()).DELETE("/v1/billing/subscription/change"));
}

/** STORY-077 D2: what can be kept at the pending downgrade's cut-over, the target's limits, the default and the choice. 409 `plan_change_not_pending` without one. */
export async function getDowngradeKeep(): Promise<ApiResult<DowngradeKeep>> {
  return settle((await client()).GET("/v1/billing/subscription/change/keep"));
}

/** Records the keep choice; 400 `validation_failed` when it does not fit the target's limits. Answers the same view as the GET. */
export async function setDowngradeKeep(body: DowngradeKeepBody): Promise<ApiResult<DowngradeKeep>> {
  return settle((await client()).PUT("/v1/billing/subscription/change/keep", { body }));
}

export async function getUsage(): Promise<ApiResult<BillingUsage>> {
  return settle((await client()).GET("/v1/billing/usage"));
}

/** The Stripe customer portal: plan changes, cards, cancellation. */
export async function openBillingPortal(): Promise<ApiResult<BillingPortalSession>> {
  return settle((await client()).POST("/v1/billing/portal-session", { body: {} }));
}
