/**
 * Every realtime event → the precise cache keys it changes (ui-ux §2, api-specification §11).
 * A blanket refetch is a performance-budget violation, so an event that is not in the published
 * set invalidates nothing — and the map is typed `Record<RealtimeEventName, …>`, so an event
 * ADDED to @nominara/client without an entry here is a compile error, not a silent no-op.
 */
import type { RealtimeEventName } from "@nominara/client";
import { isRealtimeEvent } from "@nominara/client";
import type { QueryClient } from "@tanstack/react-query";
import type { Wallet } from "@/lib/api/contract";
import { qk } from "./keys";

export type RealtimeEvent = { event: string; data: Record<string, unknown> };

/** What the client is "in" right now: the project whose route is open (null on any non-project page). */
export type RealtimeContext = { projectId: string | null };

type Handler = (qc: QueryClient, ws: string, data: Record<string, unknown>, ctx: RealtimeContext) => void;

const inv = (qc: QueryClient, key: readonly unknown[]) => void qc.invalidateQueries({ queryKey: key });
const projectOf = (d: Record<string, unknown>) => (typeof d.project_id === "string" ? d.project_id : null);

/** run.completed / run.failed: everything a finished run can have changed. */
const runFinished: Handler = (qc, ws, d) => {
  const pid = projectOf(d);
  if (typeof d.run_id === "string") inv(qc, qk.run(ws, d.run_id));
  if (pid) {
    inv(qc, qk.scorecards(ws, pid));
    inv(qc, qk.growthMap(ws, pid));
    inv(qc, qk.geo(ws, pid));
    inv(qc, qk.rendering(ws, pid));
    inv(qc, qk.matrix(ws, pid));
    inv(qc, qk.prompts(ws, pid));
    inv(qc, qk.displacements(ws, pid));
  }
  inv(qc, qk.summary(ws));
  inv(qc, qk.projects(ws));
};

const actionable =
  (extra?: (qc: QueryClient, ws: string, pid: string) => void): Handler =>
  (qc, ws, d) => {
    const pid = projectOf(d);
    inv(qc, qk.actionItems(ws));
    inv(qc, qk.summary(ws));
    if (pid) {
      inv(qc, qk.tasks(ws, pid));
      extra?.(qc, ws, pid);
    }
  };

const walletSet: Handler = (qc, ws, d) => {
  if (typeof d.available_after === "number") {
    const after = d.available_after;
    qc.setQueryData(qk.wallet(ws), (old: Wallet | undefined) => (old ? { ...old, available: after } : old));
  }
};
const walletStale: Handler = (qc, ws) => inv(qc, qk.wallet(ws));

/** Deliberately no cache key; the reason is written at each use so an empty entry never reads as an omission. */
const none: Handler = () => {};

export const REALTIME_EVENT_HANDLERS = {
  "run.progress": (qc, ws, d) => {
    if (typeof d.run_id === "string")
      qc.setQueryData(qk.run(ws, d.run_id), (old: Record<string, unknown> | undefined) =>
        old ? { ...old, status: "running", captured: d.captured, pct: d.pct, eta_ms: Number(d.eta_seconds ?? 0) * 1000 } : old,
      );
  },
  "run.completed": runFinished,
  "run.failed": runFinished,
  // scan.* are the tool-run stream (a visibility scan / prompt research), consumed by the tool screens
  // over their own SSE stream; they never touch a cached query, so there is no key to invalidate.
  "scan.engine_result": none,
  "scan.completed": none,
  "aux.audit_completed": (qc, ws, d) => {
    const pid = projectOf(d);
    inv(qc, qk.summary(ws));
    if (pid) {
      inv(qc, qk.auxAudit(ws, pid));
      inv(qc, qk.auxFindings(ws, pid));
    }
  },
  "aux.finding_created": actionable((qc, ws, pid) => inv(qc, qk.auxFindings(ws, pid))),
  "task.created": actionable(),
  "task.moved": actionable(),
  "displacement.detected": actionable((qc, ws, pid) => inv(qc, qk.displacements(ws, pid))),
  "member.changed": (qc) => inv(qc, qk.workspaces()),
  "credits.debited": walletSet,
  "credits.topped_up": walletSet,
  "credits.threshold": walletStale,
  "credits.depleted": walletStale,
  // quota.threshold: shown as a notice only; the quota figures arrive with the next entitlements read.
  "quota.threshold": none,
  // report.ready: the reports list is fetched on demand and is not cached with a realtime-driven key.
  "report.ready": none,
  // engine.degraded: lives in useLiveStore (the engine pip), which RealtimeBridge writes; no query holds it.
  "engine.degraded": none,
  // server.draining: an instruction to reconnect after a delay, handled by the transport; nothing is stale.
  "server.draining": none,
  /**
   * resync: the gateway dropped frames for a socket that blew its per-socket cap (scope "socket": anything
   * in the workspace may be stale) or for one project that blew its rate (scope "project": only that
   * project). Not a static entry — the payload decides. Prefix keys stay two/four segments, so this is
   * still a precise invalidation, not a blanket refetch of unrelated workspaces.
   * A project resync for any project other than the one the client is in cannot be attributed to a view
   * this client holds, so it is dropped (as is any frame arriving once a switch has cleared the cache,
   * which leaves nothing to invalidate and no joined project).
   */
  resync: (qc, ws, d, ctx) => {
    if (d.scope === "socket") inv(qc, qk.ws(ws));
    else if (d.scope === "project") {
      const pid = projectOf(d);
      if (pid && pid === ctx.projectId) inv(qc, qk.project(ws, pid));
    }
  },
  // error: the 4403 terminal frame is a connection event, not a cache one. The transport (connect.ts)
  // tears the socket down; there is no key to invalidate and the entry is empty on purpose.
  error: none,
} satisfies Record<RealtimeEventName, Handler>;

export function applyEvent(qc: QueryClient, ws: string, e: RealtimeEvent, ctx: RealtimeContext = { projectId: null }) {
  if (!isRealtimeEvent(e.event)) return; // unknown to the contract: invalidate nothing
  (REALTIME_EVENT_HANDLERS[e.event] as Handler)(qc, ws, e.data, ctx);
}
