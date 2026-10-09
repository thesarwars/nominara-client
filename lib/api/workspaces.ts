"use server";

import type { ActionItem, ApiResult, CheckoutSession, CreateInvitationBody, CreateWorkspaceBody, ProjectListItem, Workspace, WorkspaceSummary } from "./contract";
import { composeSummary } from "./summary";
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

const MAX_PROJECT_PAGES = 20;

/**
 * The Command Center view model, composed from GET /v1/projects (cursor-followed to the end). The
 * workspace summary endpoint is deliberately not called (NEW-A-11); plan limits come from the
 * entitlements the shell already holds.
 */
export async function getWorkspaceSummary(_workspaceId: string): Promise<ApiResult<WorkspaceSummary>> {
  const c = await client();
  const rows: ProjectListItem[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PROJECT_PAGES; page += 1) {
    const r = await settle<ProjectListItem[]>(c.GET("/v1/projects", params({}, { cursor })));
    if (!r.ok) return r;
    rows.push(...r.data);
    cursor = r.pagination?.cursor_next ?? undefined;
    if (!cursor) return { ...r, data: composeSummary(rows) };
  }
  return { ok: false, status: 502, error: { code: "internal_error", message: "The project list did not end.", request_id: "" }, wallet: null };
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
