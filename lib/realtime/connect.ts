"use client";

import { io } from "socket.io-client";
import { DATA_SOURCE } from "@/lib/env";
import type { RealtimeEvent } from "@/lib/query/realtime-map";

const EVENTS = [
  "run.progress",
  "run.completed",
  "run.failed",
  "aux.audit_completed",
  "aux.finding_created",
  "task.created",
  "task.moved",
  "displacement.detected",
  "quota.threshold",
  "credits.debited",
  "credits.threshold",
  "credits.depleted",
  "credits.topped_up",
  "report.ready",
  "engine.degraded",
  "member.changed",
  "server.draining",
] as const;

export type ConnectionState = "live" | "polling" | "offline";

/**
 * Realtime: socket.io namespace /rt on the gateway (rooms ws:{id} and proj:{id}) with a real API;
 * the demo backend's Server-Sent Events stand-in otherwise. Same events, same handler.
 */
export function connectRealtime(onEvent: (e: RealtimeEvent) => void, onState: (s: ConnectionState) => void): () => void {
  if (DATA_SOURCE === "api") {
    const url = process.env.NEXT_PUBLIC_NOMINARA_GATEWAY_URL;
    if (!url) {
      onState("polling");
      return () => {};
    }
    const socket = io(`${url}/rt`, { withCredentials: true, transports: ["websocket"] });
    socket.on("connect", () => onState("live"));
    socket.on("disconnect", () => onState("polling"));
    socket.on("connect_error", () => onState("polling"));
    for (const name of EVENTS) socket.on(name, (data: Record<string, unknown>) => onEvent({ event: name, data }));
    return () => socket.disconnect();
  }
  const es = new EventSource("/api/demo/events");
  es.onopen = () => onState("live");
  es.onerror = () => onState("polling");
  for (const name of EVENTS) es.addEventListener(name, (m) => onEvent({ event: name, data: JSON.parse((m as MessageEvent).data) }));
  return () => es.close();
}
