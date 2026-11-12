"use server";

import type { ApiResult, AuxAuditPreview, ServedTask, AuxAuditTriggered, DomainVerification, UpdateAuxFindingBody, VerificationMethod, VerificationState } from "./contract";
import type { AuxAuditView, AuxFindingView, Task } from "./pending";
import { taskFromServed } from "./task-model";
import { client, idempotencyKey, params, settle } from "./transport";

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

/** POST /v1/aux-findings/{id}/create-task (task:create). Idempotent on the key. A finding that already has an open task is NOT a conflict: the API answers with that existing task (the same one the generator made), so a promote click never duplicates and never fails. */
export async function createFindingTask(findingId: string): Promise<ApiResult<Task>> {
  const r = await settle<ServedTask>((await client()).POST("/v1/aux-findings/{id}/create-task", { ...params({ id: findingId }), body: {}, headers: { "Idempotency-Key": idempotencyKey("finding-task") } }));
  return r.ok ? { ...r, data: taskFromServed(r.data) } : r;
}

const MANUAL_AUDIT_BODY = { scope: "key_pages" as const, target_urls: [] as string[] };

/** The price of a manual re-audit, before anything is charged (owner decision 39): the figure to show and then echo. */
export async function previewAudit(projectId: string): Promise<ApiResult<AuxAuditPreview>> {
  return settle((await client()).POST("/v1/projects/{id}/aux-audits/preview", { ...params({ id: projectId }), body: MANUAL_AUDIT_BODY }));
}

/** A manual re-audit, priced; the confirmed figure is echoed so a changed price is a 409 (FR-CRD-04b). Answers 202 with the audit queued, not the finished audit. */
export async function startAudit(projectId: string, confirmedCredits: number): Promise<ApiResult<AuxAuditTriggered>> {
  return settle(
    (await client()).POST("/v1/projects/{id}/aux-audits", {
      ...params({ id: projectId }),
      body: MANUAL_AUDIT_BODY,
      headers: { "Idempotency-Key": idempotencyKey("aux-audit"), "X-Nominara-Confirmed-Credits": String(confirmedCredits) },
    }),
  );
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
