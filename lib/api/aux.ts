"use server";

import type { ApiResult, DomainVerification, UpdateAuxFindingBody, VerificationMethod, VerificationState } from "./contract";
import type { AuxAuditView, AuxFindingView, Task } from "./pending";
import { routeServed } from "./availability";
import { client, idempotencyKey, notAvailableYet, params, pending, settle } from "./transport";

/** The most recent audit: the API's `?limit=1` list. */
export async function getLatestAudit(projectId: string): Promise<ApiResult<AuxAuditView[]>> {
  return settle((await client()).GET("/v1/projects/{id}/aux-audits", params({ id: projectId }, { limit: "1" })));
}

export async function listFindings(projectId: string): Promise<ApiResult<AuxFindingView[]>> {
  return settle((await client()).GET("/v1/projects/{id}/aux-findings", params({ id: projectId }, { limit: "200" })));
}

/** Acknowledge, or won't-fix with a reason. `resolved` is never settable by a client (FR-AX-UI-04). */
export async function updateFinding(findingId: string, body: { status: "acknowledged" | "open" } | { status: "wont_fix"; reason: string }): Promise<ApiResult<AuxFindingView>> {
  const wire: UpdateAuxFindingBody = body;
  return settle((await client()).PATCH("/v1/aux-findings/{id}", { ...params({ id: findingId }), body: wire }));
}

export async function createFindingTask(findingId: string): Promise<ApiResult<Task>> {
  return routeServed.findingTask ? pending<Task>("POST", `/aux-findings/${findingId}/create-task`, {}, { "Idempotency-Key": idempotencyKey("finding-task") }) : notAvailableYet("Creating a task from a finding");
}

/** A manual re-audit, priced; the confirmed figure is echoed so a changed price is a 409 (FR-CRD-04b). */
export async function startAudit(projectId: string, confirmedCredits: number): Promise<ApiResult<AuxAuditView>> {
  return routeServed.manualAudit
    ? pending<AuxAuditView>("POST", `/projects/${projectId}/aux-audits`, { scope: "key_pages", target_urls: [] }, { "Idempotency-Key": idempotencyKey("aux-audit"), "X-Nominara-Confirmed-Credits": String(confirmedCredits) })
    : notAvailableYet("The manual re-audit");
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
