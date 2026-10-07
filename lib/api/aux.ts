"use server";

import type { ApiResult, DomainVerification, VerificationMethod, VerificationState } from "./contract";
import type { AuxAudit, AuxFinding, Task } from "./pending";
import { client, idempotencyKey, params, pending, settle } from "./transport";

/** The most recent audit (pending: the spec has GET /aux-audits/{id} but no way to find the latest). */
export async function getLatestAudit(projectId: string): Promise<ApiResult<AuxAudit[]>> {
  return pending<AuxAudit[]>("GET", `/projects/${projectId}/aux-audits?limit=1`);
}

export async function listFindings(projectId: string): Promise<ApiResult<AuxFinding[]>> {
  return pending<AuxFinding[]>("GET", `/projects/${projectId}/aux-findings`);
}

/** Acknowledge, or won't-fix with a reason. `resolved` is never settable by a client (FR-AX-UI-04). */
export async function updateFinding(findingId: string, body: { status: "acknowledged" | "open" } | { status: "wont_fix"; reason: string }): Promise<ApiResult<AuxFinding>> {
  return pending<AuxFinding>("PATCH", `/aux-findings/${findingId}`, body);
}

export async function createFindingTask(findingId: string): Promise<ApiResult<Task>> {
  return pending<Task>("POST", `/aux-findings/${findingId}/create-task`, {}, { "Idempotency-Key": idempotencyKey("finding-task") });
}

/** A manual re-audit, priced; the confirmed figure is echoed so a changed price is a 409 (FR-CRD-04b). */
export async function startAudit(projectId: string, confirmedCredits: number): Promise<ApiResult<AuxAudit>> {
  return pending<AuxAudit>("POST", `/projects/${projectId}/aux-audits`, { scope: "key_pages", target_urls: [] }, { "Idempotency-Key": idempotencyKey("aux-audit"), "X-Nominara-Confirmed-Credits": String(confirmedCredits) });
}

export async function getDomainVerification(projectId: string): Promise<ApiResult<DomainVerification>> {
  return settle((await client()).GET("/v1/projects/{id}/domain-verification", params({ id: projectId })));
}

export async function startDomainVerification(projectId: string, method: VerificationMethod): Promise<ApiResult<VerificationState>> {
  return settle((await client()).POST("/v1/projects/{id}/domain-verification", { ...params({ id: projectId }), body: { method } }));
}

export async function checkDomainVerification(projectId: string, method: VerificationMethod): Promise<ApiResult<VerificationState>> {
  return settle((await client()).POST("/v1/projects/{id}/domain-verification/check", { ...params({ id: projectId }), body: { method } }));
}
