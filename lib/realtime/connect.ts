"use client";

import { REALTIME_EVENTS, type RealtimeEventName } from "@nominara/client";
import { io } from "socket.io-client";
import { DATA_SOURCE } from "@/lib/env";
import type { RealtimeEvent } from "@/lib/query/realtime-map";

/** Every published event, taken from the generated client so a new one cannot be silently ignored. */
export const REALTIME_SUBSCRIPTIONS: readonly RealtimeEventName[] = REALTIME_EVENTS;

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
    // A 4403 `error` frame is an authorization refusal, not a transport failure: it ends the socket for good.
    // `terminated` keeps the disconnect it causes (and any late connect_error) from degrading the pip to polling.
    let terminated = false;
    const degrade = () => {
      if (!terminated) onState("polling");
    };
    socket.on("connect", () => !terminated && onState("live"));
    socket.on("disconnect", degrade);
    socket.on("connect_error", degrade);
    for (const name of REALTIME_SUBSCRIPTIONS) {
      if (name === "error") continue;
      socket.on(name, (data: Record<string, unknown>) => onEvent({ event: name, data }));
    }
    socket.on("error", () => {
      terminated = true;
      socket.io.opts.reconnection = false;
      socket.disconnect();
      onState("offline");
    });
    return () => {
      terminated = true;
      socket.disconnect();
    };
  }
  const es = new EventSource("/api/demo/events");
  es.onopen = () => onState("live");
  es.onerror = () => onState("polling");
  // "error" is EventSource's own transport event on this stand-in; the demo stream never sends the 4403 frame.
  for (const name of REALTIME_SUBSCRIPTIONS.filter((n) => n !== "error")) es.addEventListener(name, (m) => onEvent({ event: name, data: JSON.parse((m as MessageEvent).data) }));
  return () => es.close();
}
