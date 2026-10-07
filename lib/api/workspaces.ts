"use server";

import type { ActionItem, ApiResult, CreateInvitationBody, CreateWorkspaceBody, Workspace } from "./contract";
import type { MemberRow, WorkspaceSummary } from "./pending";
import { client, idempotencyKey, params, pending, settle } from "./transport";

export async function createWorkspace(body: CreateWorkspaceBody): Promise<ApiResult<Workspace>> {
  const c = await client();
  return settle(c.POST("/v1/workspaces", { body, headers: { "Idempotency-Key": idempotencyKey("ws-create") } }));
}

export async function inviteMember(workspaceId: string, body: CreateInvitationBody): Promise<ApiResult<unknown>> {
  const c = await client();
  return settle(c.POST("/v1/workspaces/{id}/invitations", { ...params({ id: workspaceId }), body }));
}

export async function getWorkspaceSummary(workspaceId: string, q: { timeframe: string; engines: string }): Promise<ApiResult<WorkspaceSummary>> {
  const qs = new URLSearchParams({ timeframe: q.timeframe, ...(q.engines ? { engines: q.engines } : {}) });
  return pending<WorkspaceSummary>("GET", `/workspaces/${workspaceId}/summary?${qs}`);
}

export async function getActionItems(workspaceId: string): Promise<ApiResult<ActionItem[]>> {
  return settle((await client()).GET("/v1/workspaces/{id}/action-items", params({ id: workspaceId })));
}

/** Paid plan choice at onboarding (page-inventory §2 step 3). Returns where to continue. */
export async function startCheckout(planKey: string): Promise<ApiResult<{ url: string }>> {
  return pending<{ url: string }>("POST", "/billing/checkout-session", { plan_key: planKey }, { "Idempotency-Key": idempotencyKey("checkout") });
}

/** Members, for assignee pickers and Team & Access. `name`/`email` are pending on the contract row. */
export async function listMembers(workspaceId: string): Promise<ApiResult<MemberRow[]>> {
  return settle((await client()).GET("/v1/workspaces/{id}/members", params({ id: workspaceId }))) as Promise<ApiResult<MemberRow[]>>;
}
