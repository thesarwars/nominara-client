"use client";

import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Me, ProjectList } from "@/lib/api/contract";
import { qk } from "@/lib/query/keys";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { RealtimeHandle } from "@/lib/realtime/connect";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { applyEvent } from "@/lib/query/realtime-map";
import { connectRealtime } from "@/lib/realtime/connect";
import { clearLiveRun, getLiveRuns, resetLiveRuns, setLiveRun } from "@/lib/realtime/live-runs";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * One realtime subscription per active workspace. Re-subscribes on workspace switch (the cache
 * is cleared by the switch itself), maps every event to precise cache keys, and feeds the
 * notification centre and the connection pip.
 */
export function RealtimeBridge({ ws }: { ws: string }) {
  const qc = useQueryClient();
  // The route's project, read through a ref so navigating between projects never reconnects the socket.
  const routeProject = useRef<string | null>(null);
  const handle = useRef<RealtimeHandle | null>(null);
  // The route segment is a SLUG (app/(dashboard)/p/[project]); the gateway's rooms and resync frames speak UUIDs.
  // Resolve through the workspace project list the shell already loads (observed, never fetched from here), and
  // join only once it resolves: an unresolved slug sent as an id is a refusal, and a refusal is terminal.
  const segment = /^\/p\/([^/]+)/.exec(usePathname() ?? "")?.[1] ?? null;
  const list = useQuery<ProjectList>({ queryKey: qk.projects(ws), queryFn: skipToken });
  const projectId = segment ? (list.data?.find((p) => p.slug === segment || p.id === segment)?.id ?? null) : null;
  useEffect(() => {
    routeProject.current = projectId;
    if (projectId) handle.current?.joinProject(projectId);
  }, [projectId]);
  useEffect(() => {
    const live = useLiveStore.getState();
    live.reset();
    resetLiveRuns(qc, ws);
    const h = connectRealtime(
      ws,
      (e) => {
        const d = e.data;
        // STORY-031 (review round 3): the push is recorded BEFORE applyEvent, whose engine.degraded handler re-reads the engine
        // status. That re-read must be ordered after the push so it can overrule it (useDegradedEngines): the read is the
        // authority once it is newer, and only it can say "delayed" (stage 4) or "recovered".
        if (e.event === "engine.degraded" && typeof d.engine_key === "string") live.setEngineDegraded(d.engine_key, d.circuit_state === "closed" ? null : String(d.since ?? new Date().toISOString()));
        // "Joined" is what the gateway accepted, not what the URL says.
        applyEvent(qc, ws, e, { joinedProjects: h.joinedProjects() });
        // A resync means frames were dropped, possibly this project's run.completed: stop trusting the live entry
        // so the run view falls back to polling the run itself.
        if (e.event === "resync" && d.scope === "project" && typeof d.project_id === "string" && h.joinedProjects().has(d.project_id)) clearLiveRun(qc, ws, d.project_id);
        // A socket-scope drop is larger: any run.completed may be gone, so no live entry is trusted.
        if (e.event === "resync" && d.scope === "socket") for (const pid of Object.keys(getLiveRuns(qc, ws))) clearLiveRun(qc, ws, pid);
        // Only while this workspace is still the session's: a frame from the OLD workspace's socket that lands between the
        // switch's cache clear and this socket's teardown must not write a row (a run of the old tenant) into the emptied cache.
        const stillActive = qc.getQueryData<Me>(qk.me())?.active_workspace_id === ws;
        if (stillActive && (e.event === "run.progress" || e.event === "run.completed" || e.event === "run.failed") && typeof d.project_id === "string") {
          const prev = getLiveRuns(qc, ws)[d.project_id];
          setLiveRun(qc, ws, {
            run_id: String(d.run_id),
            project_id: d.project_id,
            planned: Number(d.planned ?? prev?.planned ?? 0),
            captured: Number(d.captured ?? prev?.captured ?? 0),
            pct: e.event === "run.completed" ? 100 : Number(d.pct ?? prev?.pct ?? 0),
            eta_seconds: typeof d.eta_ms === "number" ? Math.round(d.eta_ms / 1000) : null,
            state: e.event === "run.progress" ? "running" : e.event === "run.completed" ? "completed" : "failed",
            failed_engines: Array.isArray(d.failed_engines) ? (d.failed_engines as string[]) : undefined,
          });
        }
        if (e.event === "run.completed") {
          // The status is the run's own: a partial or failed run never reads "complete" (honesty). The link is built only when the
          // shell's project list names the project; a link that cannot be built is omitted, never guessed.
          const project = typeof d.project_id === "string" ? qc.getQueryData<ProjectList>(qk.projects(ws))?.find((p) => p.id === d.project_id) : undefined;
          // A count appears only when the server sent a number: an absent one is not zero.
          const clauses = [typeof d.captured === "number" ? `${d.captured} answers captured` : null, typeof d.failed === "number" && d.failed > 0 ? `${d.failed} failed` : null].filter((c): c is string => c !== null);
          const head = d.status === "failed" ? "Scan failed" : d.status === "partial" ? "Scan finished with gaps" : "Scan complete";
          live.notify({
            title: project ? `${head} — ${project.name}` : head,
            ...(clauses.length > 0 ? { body: `${clauses.join(", ")}.` } : {}),
            ...(project && typeof d.run_id === "string" ? { href: `/p/${project.slug}/overview?run=${d.run_id}` } : {}),
          });
        }
        if (e.event === "credits.depleted") live.notify({ title: "Credits used up for this cycle", body: METRIC_COPY.scheduled_tracking_continues, href: "/settings/billing" });
        if (e.event === "task.created") live.notify({ title: "New task", body: String(d.title ?? "") });
      },
      (s) => useLiveStore.getState().setConnection(s),
    );
    handle.current = h;
    if (routeProject.current) h.joinProject(routeProject.current);
    return () => {
      handle.current = null;
      h.close();
    };
  }, [qc, ws]);
  return null;
}
