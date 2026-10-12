/**
 * Every realtime event → the precise cache keys it changes (ui-ux §2, api-specification §11).
 * A blanket refetch is a performance-budget violation, so unknown events invalidate nothing.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { Wallet } from "@/lib/api/contract";
import { qk } from "./keys";

export type RealtimeEvent = { event: string; data: Record<string, unknown> };

export function applyEvent(qc: QueryClient, ws: string, e: RealtimeEvent) {
  const pid = typeof e.data.project_id === "string" ? e.data.project_id : null;
  const invalidate = (key: readonly unknown[]) => qc.invalidateQueries({ queryKey: key });
  switch (e.event) {
    case "run.progress":
      if (typeof e.data.run_id === "string")
        qc.setQueryData(qk.run(ws, e.data.run_id), (old: Record<string, unknown> | undefined) =>
          old ? { ...old, status: "running", captured: e.data.captured, pct: e.data.pct, eta_ms: Number(e.data.eta_seconds ?? 0) * 1000 } : old,
        );
      break;
    case "run.completed":
    case "run.failed":
    case "run.canceled":
      if (typeof e.data.run_id === "string") invalidate(qk.run(ws, e.data.run_id));
      if (pid) {
        invalidate(qk.scorecards(ws, pid));
        invalidate(qk.growthMap(ws, pid));
        invalidate(qk.geo(ws, pid));
        invalidate(qk.rendering(ws, pid));
        invalidate(qk.matrix(ws, pid));
        invalidate(qk.prompts(ws, pid));
        invalidate(qk.displacements(ws, pid));
      }
      invalidate(qk.summary(ws));
      invalidate(qk.projects(ws));
      break;
    case "task.created":
    case "task.moved":
    case "displacement.detected":
    case "aux.finding_created":
      invalidate(qk.actionItems(ws));
      invalidate(qk.summary(ws));
      if (pid) {
        invalidate(qk.tasks(ws, pid));
        if (e.event === "displacement.detected") invalidate(qk.displacements(ws, pid));
        if (e.event === "aux.finding_created") invalidate(qk.auxFindings(ws, pid));
      }
      break;
    case "aux.audit_completed":
      invalidate(qk.summary(ws));
      if (pid) {
        invalidate(qk.auxAudit(ws, pid));
        invalidate(qk.auxFindings(ws, pid));
      }
      break;
    case "credits.debited":
    case "credits.topped_up":
      if (typeof e.data.available_after === "number") {
        const after = e.data.available_after;
        qc.setQueryData(qk.wallet(ws), (old: Wallet | undefined) => (old ? { ...old, available: after } : old));
      }
      break;
    case "credits.threshold":
    case "credits.depleted":
      invalidate(qk.wallet(ws));
      break;
    case "member.changed":
      invalidate(qk.workspaces());
      break;
  }
}
