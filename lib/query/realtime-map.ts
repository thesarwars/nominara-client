/**
 * Every realtime event → the precise cache keys it changes (ui-ux §2, api-specification §11).
 * A blanket refetch is a performance-budget violation, so an event that is not in the published
 * set invalidates nothing — and the map is typed `Record<RealtimeEventName, …>`, so an event
 * ADDED to @nominara/client without an entry here is a compile error, not a silent no-op.
 */
import type { RealtimeEventName, components } from "@nominara/client";
import { isRealtimeEvent, type REALTIME_EVENT_SCHEMAS } from "@nominara/client";
import type { QueryClient } from "@tanstack/react-query";
import type { Wallet } from "@/lib/api/contract";
import { qk } from "./keys";

export type RealtimeEvent = { event: string; data: Record<string, unknown> };

/** What the client is "in" right now: the project rooms the gateway has accepted on this connection. */
export type RealtimeContext = { joinedProjects: ReadonlySet<string> };

type Schemas = components["schemas"];
/**
 * Each event's published payload. @nominara/client's index does not re-export its own `RealtimeEventPayloads`
 * (it is declared in dist/events.d.ts only), so the pairing is restated here from the same generated schemas;
 * a schema renamed or dropped upstream fails the type-check. Replace with the client's export when it ships it.
 */
type RealtimeEventPayloads = {
  "run.progress": Schemas["RunProgressEvent"];
  "run.completed": Schemas["RunCompletedEvent"];
  "run.failed": Schemas["RunFailedEvent"];
  "scan.engine_result": Schemas["ScanEngineResultEvent"];
  "scan.completed": Schemas["ScanCompletedEvent"];
  "aux.audit_completed": Schemas["AuxAuditCompletedEvent"];
  "aux.finding_created": Schemas["AuxFindingCreatedEvent"];
  "task.created": Schemas["TaskCreatedEvent"];
  "displacement.detected": Schemas["DisplacementDetectedEvent"];
  "task.moved": Schemas["TaskMovedEvent"];
  "member.changed": Schemas["MemberChangedEvent"];
  "credits.topped_up": Schemas["CreditsToppedUpEvent"];
  "quota.threshold": Schemas["QuotaThresholdEvent"];
  "credits.debited": Schemas["CreditsDebitedEvent"];
  "credits.threshold": Schemas["CreditsThresholdEvent"];
  "credits.depleted": Schemas["CreditsDepletedEvent"];
  "report.ready": Schemas["ReportReadyEvent"];
  "engine.degraded": Schemas["EngineDegradedEvent"];
  "server.draining": Schemas["ServerDrainingEvent"];
  resync: Schemas["ResyncEvent"];
  error: Schemas["ErrorEvent"];
};
type RealtimeEventPayload<K extends RealtimeEventName> = RealtimeEventPayloads[K];

/**
 * Pairing guard. The restated map above is a hand-written contract surface, so each event's payload TYPE must carry exactly
 * the property names of that event's generated JSON Schema (REALTIME_EVENT_SCHEMAS): two schema references swapped here, or an
 * upstream re-pairing, stops compiling. TODO(api): re-export `RealtimeEventPayloads` from api/client/src/index.ts and delete
 * the restatement and this guard.
 */
type SchemaKeys<K extends RealtimeEventName> = (typeof REALTIME_EVENT_SCHEMAS)[K] extends { readonly properties: infer P } ? keyof P : never;
type PairingHolds = { [K in RealtimeEventName]: [SchemaKeys<K>] extends [keyof RealtimeEventPayloads[K]] ? ([keyof RealtimeEventPayloads[K]] extends [SchemaKeys<K>] ? true : false) : false };
export type RealtimePairingIsExact = PairingHolds extends Record<RealtimeEventName, true> ? true : never;
const pairingIsExact: RealtimePairingIsExact = true;
void pairingIsExact;

/** Each handler receives its own event's published payload, so a renamed or missing field is a compile error. */
type Handler<K extends RealtimeEventName> = (qc: QueryClient, ws: string, data: RealtimeEventPayload<K>, ctx: RealtimeContext) => void;
/** For helpers shared by several events: any payload that carries a project id. */
type SharedHandler = (qc: QueryClient, ws: string, data: { project_id?: string | null }, ctx: RealtimeContext) => void;

const inv = (qc: QueryClient, key: readonly unknown[]) => void qc.invalidateQueries({ queryKey: key });
const projectOf = (d: { project_id?: string | null }) => (typeof d.project_id === "string" ? d.project_id : null);

/** run.completed / run.failed: everything a finished run can have changed. */
const runFinished: Handler<"run.completed" | "run.failed"> = (qc, ws, d) => {
  const pid = projectOf(d);
  inv(qc, qk.run(ws, d.run_id));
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
  (extra?: (qc: QueryClient, ws: string, pid: string) => void): SharedHandler =>
  (qc, ws, d) => {
    const pid = projectOf(d);
    inv(qc, qk.actionItems(ws));
    inv(qc, qk.summary(ws));
    if (pid) {
      inv(qc, qk.tasks(ws, pid));
      extra?.(qc, ws, pid);
    }
  };

const walletSet: Handler<"credits.debited" | "credits.topped_up"> = (qc, ws, d) => {
  const after = d.available_after;
  qc.setQueryData(qk.wallet(ws), (old: Wallet | undefined) => (old ? { ...old, available: after } : old));
};
const walletStale: Handler<"credits.threshold" | "credits.depleted"> = (qc, ws) => inv(qc, qk.wallet(ws));

/**
 * STORY-175 AC5 / owner decision 79: a run started elsewhere (a schedule, another member) has no "started" event, and none is added.
 * The first `run.progress` for a run this client has not seen stands in for it and re-reads the summary, so a Command Center card
 * moves to "Scanning" without a reload. Later frames of the same run only write the run cache. The set is per QueryClient and
 * workspace (a run id is never trusted across tenants) and bounded; an evicted id costs one extra summary read, never a wrong view.
 */
const SEEN_RUNS_MAX = 256;
const seenRuns = new WeakMap<QueryClient, Map<string, Set<string>>>();
function firstSightOf(qc: QueryClient, ws: string, runId: string): boolean {
  let byWs = seenRuns.get(qc);
  if (!byWs) seenRuns.set(qc, (byWs = new Map()));
  let seen = byWs.get(ws);
  if (!seen) byWs.set(ws, (seen = new Set()));
  if (seen.has(runId)) return false;
  if (seen.size >= SEEN_RUNS_MAX) seen.delete(seen.values().next().value as string);
  seen.add(runId);
  return true;
}

/** Deliberately no cache key; the reason is written at each use so an empty entry never reads as an omission. */
const none = () => {};

export const REALTIME_EVENT_HANDLERS = {
  // eta_ms is `number | null` on the wire; an unknown ETA stays null and is never turned into 0.
  "run.progress": (qc, ws, d) => {
    qc.setQueryData(qk.run(ws, d.run_id), (old: Record<string, unknown> | undefined) =>
      old ? { ...old, status: "running", captured: d.captured, pct: d.pct, eta_ms: d.eta_ms } : old,
    );
    if (firstSightOf(qc, ws, d.run_id)) inv(qc, qk.summary(ws));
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
  // engine.degraded: RealtimeBridge writes the push into useLiveStore (the engine pip shows it at once), and the per-engine status
  // read the pip merges it with (STORY-031, first paint) is re-read. The API sends no recovery event (only `circuit_state: open`,
  // when a cell is skipped), so the warning clears when a status read fetched after the push reports the engine healthy.
  "engine.degraded": (qc, ws) => inv(qc, qk.engineStatus(ws)),
  // server.draining: the gateway is about to close the socket. connect.ts has no handler for it: the server's close
  // triggers socket.io's own reconnect with backoff, and the rooms are re-joined on the next `connect`. Nothing is stale.
  "server.draining": none,
  /**
   * resync: the gateway dropped frames for a socket that blew its per-socket cap (scope "socket": anything
   * workspace-level, and every joined project, may be stale) or for one project that blew its rate (scope "project": only that
   * project). Not a static entry — the payload decides. Prefix keys stay two/four segments, so this is
   * still a precise invalidation, not a blanket refetch of unrelated workspaces.
   * A project resync for a project whose room the gateway has not accepted cannot be attributed to a view
   * this client holds, so it is dropped. Keys are workspace-scoped, so a frame applied under a workspace
   * that a switch has since left touches nothing of the new one.
   */
  resync: (qc, ws, d, ctx) => {
    if (d.scope === "socket") {
      // Workspace-level keys, plus the rooms this socket holds. The gateway sends a project-bearing frame only to a
      // socket in that project's room, so an unjoined project cannot have missed anything.
      void qc.invalidateQueries({ queryKey: qk.ws(ws), predicate: (q) => q.queryKey[2] !== "project" });
      for (const pid of ctx.joinedProjects) inv(qc, qk.project(ws, pid));
    } else if (d.scope === "project") {
      const pid = projectOf(d);
      if (pid && ctx.joinedProjects.has(pid)) inv(qc, qk.project(ws, pid));
    }
  },
  // error: the 4403 terminal frame is a connection event, not a cache one. The transport (connect.ts)
  // tears the socket down; there is no key to invalidate and the entry is empty on purpose.
  error: none,
} satisfies { [K in RealtimeEventName]: Handler<K> };

export function applyEvent(qc: QueryClient, ws: string, e: RealtimeEvent, ctx: RealtimeContext = { joinedProjects: new Set() }) {
  if (!isRealtimeEvent(e.event)) return; // unknown to the contract: invalidate nothing
  // The wire is not validated here: the cast is the one place a payload is trusted to match its event name.
  (REALTIME_EVENT_HANDLERS[e.event] as (qc: QueryClient, ws: string, data: unknown, ctx: RealtimeContext) => void)(qc, ws, e.data, ctx);
}
