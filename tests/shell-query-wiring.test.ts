// @vitest-environment node
import { REALTIME_EVENTS, type RealtimeEventName } from "@nominara/client";
import { QueryClient } from "@tanstack/react-query";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { qk, STALE } from "@/lib/query/keys";
import { applyEvent, type RealtimeContext } from "@/lib/query/realtime-map";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = join(dir, n);
    return statSync(join(ROOT, p)).isDirectory() ? walk(p) : p.endsWith(".tsx") || p.endsWith(".ts") ? [p] : [];
  });
}

describe("STORY-086 Query AC1: per-surface staleTime matches ui-ux §2", () => {
  it("STORY-086 Query AC1: scorecards 60 s, Growth Map 120 s, prompt matrix 30 s, task list 0", () => {
    expect(STALE.scorecards).toBe(60_000);
    expect(STALE.growthMap).toBe(120_000);
    expect(STALE.matrix).toBe(30_000);
    expect(STALE.tasks).toBe(0);
  });
  it("STORY-086 Query AC1: EVERY useQuery on scorecards, Growth Map, matrix or tasks declares its table staleTime (a missing one is a failure)", () => {
    const offenders = [...walk("components"), ...walk("app")].flatMap((f) => queryCalls(read(f)).flatMap((c) => queryOffenders(f, c)));
    expect(offenders).toEqual([]);
    // the four surfaces the table names are all actually queried
    const keys = new Set([...walk("components"), ...walk("app")].flatMap((f) => queryCalls(read(f)).map((c) => /queryKey:\s*qk\.(\w+)\(/.exec(c)?.[1])));
    for (const k of ["scorecards", "growthMap", "matrix", "tasks"]) expect(keys.has(k), `no useQuery on qk.${k}`).toBe(true);
  });
  it("STORY-086 Query AC1 (failing case): the guard reports a query with no staleTime, a literal, or another surface's value", () => {
    expect(queryOffenders("x", "useQuery({ queryKey: qk.scorecards(a), queryFn: f, enabled })")).toHaveLength(1);
    expect(queryOffenders("x", "useQuery({ queryKey: qk.growthMap(a), staleTime: 5000 })")).toHaveLength(1);
    expect(queryOffenders("x", "useQuery({ queryKey: qk.matrix(a), staleTime: STALE.tasks })")).toHaveLength(1);
    expect(queryOffenders("x", "useQuery({ queryKey: qk.tasks(a), staleTime: STALE.tasks })")).toEqual([]);
    expect(queryOffenders("x", "useQuery({ queryKey: qk.themes(a) })")).toEqual([]);
  });
});

/** The balanced-paren body of every `useQuery(...)` call in a source text. */
function queryCalls(src: string): string[] {
  const out: string[] = [];
  for (let at = src.indexOf("useQuery("); at > -1; at = src.indexOf("useQuery(", at + 1)) {
    let depth = 0;
    for (let i = at + "useQuery".length; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) {
        out.push(src.slice(at, i + 1));
        break;
      }
    }
  }
  return out;
}
function queryOffenders(file: string, call: string): string[] {
  const key = /queryKey:\s*qk\.(scorecards|growthMap|matrix|tasks)\(/.exec(call)?.[1];
  if (!key) return [];
  return call.includes(`staleTime: STALE.${key}`) ? [] : [`${file}: useQuery on qk.${key} lacks staleTime: STALE.${key}`];
}

/** One minimal, schema-shaped payload per published event. */
const P1 = "11111111-1111-4111-8111-111111111111";
const payloads: Record<RealtimeEventName, Record<string, unknown>> = {
  "run.progress": { run_id: "r1", project_id: P1, planned: 4, captured: 1, pct: 25, eta_ms: null },
  "run.completed": { run_id: "r1", project_id: P1, captured: 4 },
  "run.failed": { run_id: "r1", project_id: P1 },
  "scan.engine_result": { scan_id: "s1", engine_key: "gemini" },
  "scan.completed": { scan_id: "s1" },
  "aux.audit_completed": { project_id: P1 },
  "aux.finding_created": { project_id: P1 },
  "task.created": { project_id: P1, task_id: "t1", title: "x" },
  "displacement.detected": { project_id: P1 },
  "task.moved": { project_id: P1, task_id: "t1" },
  "member.changed": { workspace_id: "w1" },
  "credits.topped_up": { available_after: 10 },
  "quota.threshold": {},
  "credits.debited": { available_after: 9 },
  "credits.threshold": {},
  "credits.depleted": {},
  "report.ready": {},
  "engine.degraded": { engine_key: "gemini", circuit_state: "open" },
  "server.draining": {},
  resync: { reason: "rate_limited", scope: "socket", project_id: null },
  error: { close_code: 4403, reason: "forbidden" },
};
const ctx: RealtimeContext = { joinedProjects: new Set([P1]) };

/** What a blanket refetch looks like: no key, a one-segment `["ws"]`, or a key naming a different workspace. */
type Call = { method: string; filters: { queryKey?: readonly unknown[]; predicate?: unknown } | undefined };
function violations(calls: Call[], ws: string): string[] {
  return calls.flatMap(({ method, filters }) => {
    const key = filters?.queryKey;
    if (!key || key.length === 0) return [`${method} with no queryKey`];
    if (key[0] === "ws" && (key.length < 2 || key[1] !== ws)) return [`${method}(${JSON.stringify(key)}) is not scoped to workspace ${ws}`];
    if (key[0] !== "ws" && key[0] !== "workspaces" && key[0] !== "me") return [`${method}(${JSON.stringify(key)}) is outside the documented key space`];
    // The whole-workspace prefix (and `["ws", ws, "project"]`, every project) is a workspace-wide refetch unless a predicate narrows it:
    // it cancels and restarts in-flight requests on every surface. Only resync scope="socket" narrows it, with a predicate.
    if (key[0] === "ws" && !filters?.predicate && (key.length <= 2 || (key.length === 3 && key[2] === "project"))) return [`${method}(${JSON.stringify(key)}) is a workspace-wide invalidation with no predicate`];
    return [];
  });
}
function record(apply: (qc: QueryClient) => void): Call[] {
  const qc = new QueryClient();
  const calls: Call[] = [];
  // invalidateQueries calls refetchQueries internally; only the app's own (outermost) call is the app's choice.
  let depth = 0;
  for (const method of ["invalidateQueries", "refetchQueries", "resetQueries"] as const) {
    const orig = qc[method].bind(qc) as (f?: Call["filters"]) => Promise<void>;
    vi.spyOn(qc, method).mockImplementation(((f?: Call["filters"]) => {
      if (depth === 0) calls.push({ method, filters: f });
      depth++;
      try {
        return orig(f);
      } finally {
        depth--;
      }
    }) as never);
  }
  apply(qc);
  return calls;
}

describe("STORY-086 Query AC2 (scenario 11): every realtime event maps to a precise invalidation key", () => {
  for (const name of REALTIME_EVENTS) {
    it(`STORY-086 scenario 11: ${name} issues only workspace-scoped, keyed invalidations`, () => {
      const calls = record((qc) => applyEvent(qc, "w1", { event: name, data: payloads[name] }, ctx));
      expect(violations(calls, "w1")).toEqual([]);
    });
  }
  it("STORY-086 scenario 11: task.created invalidates exactly the action-item queue, the summary and that project's tasks", () => {
    const calls = record((qc) => applyEvent(qc, "w1", { event: "task.created", data: payloads["task.created"] }, ctx));
    expect(calls.map((c) => c.filters?.queryKey)).toEqual([qk.actionItems("w1"), qk.summary("w1"), qk.tasks("w1", P1)]);
  });
  it("STORY-086 scenario 11: run.completed touches that project's own surfaces and no other project's", () => {
    const calls = record((qc) => applyEvent(qc, "w1", { event: "run.completed", data: payloads["run.completed"] }, ctx));
    for (const c of calls) {
      const k = c.filters?.queryKey as readonly string[];
      if (k[2] === "project") expect(k[3]).toBe(P1);
    }
    expect(calls.length).toBeGreaterThan(3);
  });
  it("STORY-086 scenario 11 (failing case): a handler that invalidates with no key is reported, so a blanket refetch fails this suite", () => {
    const blanket = record((qc) => void qc.invalidateQueries());
    expect(violations(blanket, "w1")).toEqual(["invalidateQueries with no queryKey"]);
    const wide = record((qc) => void qc.invalidateQueries({ queryKey: ["ws"] }));
    expect(violations(wide, "w1")).toHaveLength(1);
    const other = record((qc) => void qc.invalidateQueries({ queryKey: qk.summary("w2") }));
    expect(violations(other, "w1")).toHaveLength(1);
    const refetch = record((qc) => void qc.refetchQueries({}));
    expect(violations(refetch, "w1")).toHaveLength(1);
    // the realistic form: the whole CURRENT workspace, or every project of it, with no predicate
    const wholeWs = record((qc) => void qc.invalidateQueries({ queryKey: qk.ws("w1") }));
    expect(violations(wholeWs, "w1")).toHaveLength(1);
    const allProjects = record((qc) => void qc.invalidateQueries({ queryKey: ["ws", "w1", "project"] }));
    expect(violations(allProjects, "w1")).toHaveLength(1);
    const narrowed = record((qc) => void qc.invalidateQueries({ queryKey: qk.ws("w1"), predicate: (q) => q.queryKey[2] !== "project" }));
    expect(violations(narrowed, "w1")).toEqual([]);
  });
  it("STORY-086 scenario 11 (failing case): task.moved rewritten to invalidate the whole workspace is reported", () => {
    const calls = record((qc) => void qc.invalidateQueries({ queryKey: qk.ws("w1") }));
    expect(violations(calls, "w1")).not.toEqual([]);
  });
});

/**
 * Each event's exact invalidation set: a CHARACTERISATION SNAPSHOT of lib/query/realtime-map.ts, approved in review. There is no
 * reference source for it: ui-ux §2 says only that every event maps to a precise key, and api-specification Decision D4 says no key
 * list is defined in the references. Do not read this table as spec. If the owner publishes the map (ui-ux §2 / STORY-026 AC10), cite
 * it here and re-derive the table from it. A handler that widens its key list, or drops a surface, fails here. Events that only write the cache
 * (setQueryData) or touch no query are listed with [].
 */
const W = "w1";
const P = P1;
const EXPECTED: Record<RealtimeEventName, readonly (readonly unknown[])[]> = {
  "run.progress": [], // cache write only; the Command Center learns of runs started elsewhere by polling (STORY-175 AC5, decision 81a)
  "run.completed": [qk.run(W, "r1"), qk.scorecards(W, P), qk.growthMap(W, P), qk.geo(W, P), qk.rendering(W, P), qk.matrix(W, P), qk.prompts(W, P), qk.displacements(W, P), qk.summary(W), qk.projects(W)],
  "run.failed": [qk.run(W, "r1"), qk.scorecards(W, P), qk.growthMap(W, P), qk.geo(W, P), qk.rendering(W, P), qk.matrix(W, P), qk.prompts(W, P), qk.displacements(W, P), qk.summary(W), qk.projects(W)],
  "scan.engine_result": [],
  "scan.completed": [],
  "aux.audit_completed": [qk.summary(W), qk.auxAudit(W, P), qk.auxFindings(W, P)],
  "aux.finding_created": [qk.actionItems(W), qk.summary(W), qk.tasks(W, P), qk.auxFindings(W, P)],
  "task.created": [qk.actionItems(W), qk.summary(W), qk.tasks(W, P)],
  "displacement.detected": [qk.actionItems(W), qk.summary(W), qk.tasks(W, P), qk.displacements(W, P)],
  "task.moved": [qk.actionItems(W), qk.summary(W), qk.tasks(W, P)],
  "member.changed": [qk.workspaces()],
  "credits.topped_up": [],
  "quota.threshold": [],
  "credits.debited": [],
  "credits.threshold": [qk.wallet(W)],
  "credits.depleted": [qk.wallet(W)],
  "report.ready": [],
  "engine.degraded": [qk.engineStatus(W), qk.engineHealth(W)], // STORY-090: and the per-project engine health reads (the engine-health prefix only) // STORY-031: the per-engine status read (first paint) is re-read on the push
  "server.draining": [],
  resync: [qk.ws(W), qk.project(W, P)], // scope "socket": workspace-level (predicate-narrowed) + each joined project room
  error: [],
};
describe("STORY-086 Query AC2 (scenario 11): each event invalidates exactly its documented key list", () => {
  for (const name of REALTIME_EVENTS) {
    it(`STORY-086 scenario 11: ${name} invalidates exactly its mapped keys`, () => {
      const calls = record((qc) => applyEvent(qc, W, { event: name, data: payloads[name] }, ctx));
      expect(calls.map((c) => c.filters?.queryKey)).toEqual(EXPECTED[name]);
    });
  }
  it("STORY-086 scenario 11: resync scope=socket's workspace-level call carries a predicate that excludes project keys", () => {
    const calls = record((qc) => applyEvent(qc, W, { event: "resync", data: payloads.resync }, ctx));
    const pred = calls[0]!.filters?.predicate as (q: { queryKey: readonly unknown[] }) => boolean;
    expect(typeof pred).toBe("function");
    expect(pred({ queryKey: qk.summary(W) })).toBe(true);
    expect(pred({ queryKey: qk.scorecards(W, P) })).toBe(false);
    expect(calls[1]!.filters?.predicate).toBeUndefined();
  });
});
