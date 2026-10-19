"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { applyEvent } from "@/lib/query/realtime-map";
import { connectRealtime } from "@/lib/realtime/connect";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * One realtime subscription per active workspace. Re-subscribes on workspace switch (the cache
 * is cleared by the switch itself), maps every event to precise cache keys, and feeds the
 * notification centre and the connection pip.
 */
export function RealtimeBridge({ ws }: { ws: string }) {
  const qc = useQueryClient();
  // The project whose route is open, read through a ref so navigating between projects never reconnects the socket.
  const joined = useRef<string | null>(null);
  const projectId = /^\/p\/([^/]+)/.exec(usePathname() ?? "")?.[1] ?? null;
  useEffect(() => {
    joined.current = projectId;
  }, [projectId]);
  useEffect(() => {
    const live = useLiveStore.getState();
    live.reset();
    return connectRealtime(
      (e) => {
        applyEvent(qc, ws, e, { projectId: joined.current });
        const d = e.data;
        if ((e.event === "run.progress" || e.event === "run.completed" || e.event === "run.failed") && typeof d.project_id === "string") {
          const prev = useLiveStore.getState().runs[d.project_id];
          live.setRun({
            run_id: String(d.run_id),
            project_id: d.project_id,
            planned: Number(d.planned ?? prev?.planned ?? 0),
            captured: Number(d.captured ?? prev?.captured ?? 0),
            pct: e.event === "run.completed" ? 100 : Number(d.pct ?? prev?.pct ?? 0),
            eta_seconds: Number(d.eta_seconds ?? 0),
            state: e.event === "run.progress" ? "running" : e.event === "run.completed" ? "completed" : "failed",
            failed_engines: Array.isArray(d.failed_engines) ? (d.failed_engines as string[]) : undefined,
          });
        }
        if (e.event === "run.completed") live.notify({ title: "Scan complete", body: `${d.captured ?? 0} answers captured.` });
        if (e.event === "credits.depleted") live.notify({ title: "Credits used up for this cycle", body: METRIC_COPY.scheduled_tracking_continues, href: "/settings/billing" });
        if (e.event === "task.created") live.notify({ title: "New task", body: String(d.title ?? "") });
        if (e.event === "engine.degraded" && typeof d.engine_key === "string") live.setEngineDegraded(d.engine_key, d.circuit_state === "closed" ? null : String(d.since ?? new Date().toISOString()));
      },
      (s) => useLiveStore.getState().setConnection(s),
    );
  }, [qc, ws]);
  return null;
}
