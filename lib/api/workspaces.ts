"use server";

import type { ActionItem, ApiResult, CheckoutSession, CreateInvitationBody, CreateWorkspaceBody, Workspace, WorkspaceSummary } from "./contract";
import type { MemberRow } from "./pending";
import { client, idempotencyKey, params, settle } from "./transport";

export async function createWorkspace(body: CreateWorkspaceBody): Promise<ApiResult<Workspace>> {
  const c = await client();
  return settle(c.POST("/v1/workspaces", { body, headers: { "Idempotency-Key": idempotencyKey("ws-create") } }));
}

export async function inviteMember(workspaceId: string, body: CreateInvitationBody): Promise<ApiResult<unknown>> {
  const c = await client();
  return settle(c.POST("/v1/workspaces/{id}/invitations", { ...params({ id: workspaceId }), body }));
}

/**
 * The Command Center view model from ONE GET /v1/workspaces/{id}/summary (FR-DASH-01: "Renders from one
 * GET /workspaces/{id}/summary"; owner decision 2026-10-23, STORY-089 Matrix AC2). The route is scope-filtered on the
 * server (`@ScopedByQuery`), so its rows and counts are already the caller's readable set.
 */
export async function getWorkspaceSummary(workspaceId: string): Promise<ApiResult<WorkspaceSummary>> {
  return settle((await client()).GET("/v1/workspaces/{id}/summary", params({ id: workspaceId })));
}

export type ActionItemPage = { items: ActionItem[]; next: string | null };

/** One page of the cross-project queue (cursor-paginated, NFR-API-03). `next` is null on the last page. */
export async function getActionItems(workspaceId: string, cursor?: string): Promise<ApiResult<ActionItemPage>> {
  const r = await settle<ActionItem[]>((await client()).GET("/v1/workspaces/{id}/action-items", params({ id: workspaceId }, { cursor })));
  return r.ok ? { ...r, data: { items: r.data, next: r.pagination?.cursor_next ?? null } } : r;
}

/** Paid plan choice at onboarding (page-inventory §2 step 3). Returns where to continue. */
export async function startCheckout(planKey: string, billingInterval: "monthly" | "annual" = "monthly"): Promise<ApiResult<CheckoutSession>> {
  return settle((await client()).POST("/v1/billing/checkout-session", { body: { plan_key: planKey, billing_interval: billingInterval }, headers: { "Idempotency-Key": idempotencyKey("checkout") } }));
}

/** Members, for assignee pickers and Team & Access. `name`/`email` are pending on the contract row. */
export async function listMembers(workspaceId: string): Promise<ApiResult<MemberRow[]>> {
  return settle((await client()).GET("/v1/workspaces/{id}/members", params({ id: workspaceId }))) as Promise<ApiResult<MemberRow[]>>;
}
