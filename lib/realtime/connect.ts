"use client";

import { REALTIME_EVENTS, type RealtimeEventName } from "@nominara/client";
import { io } from "socket.io-client";
import { DATA_SOURCE } from "@/lib/env";
import type { RealtimeEvent } from "@/lib/query/realtime-map";

/** Every published event, taken from the generated client so a new one cannot be silently ignored. */
export const REALTIME_SUBSCRIPTIONS: readonly RealtimeEventName[] = REALTIME_EVENTS;

export type ConnectionState = "live" | "polling" | "offline";

/** What the bridge holds: the way out, the way to ask for a project room, and the rooms actually held. */
export type RealtimeHandle = {
  close: () => void;
  /** Ask for `proj:{id}`. Idempotent; sent once the workspace room has been accepted, and again after a reconnect. */
  joinProject: (projectId: string) => void;
  /** The project rooms the gateway has ACCEPTED on the current connection (not the ones merely requested). */
  joinedProjects: () => ReadonlySet<string>;
};

type JoinAck = { joined?: boolean } | undefined;

/**
 * Realtime: socket.io namespace /rt on the gateway (rooms ws:{id} and proj:{id}) with a real API;
 * the demo backend's Server-Sent Events stand-in otherwise. Same events, same handler.
 *
 * The gateway puts a socket in no room until it sends `join:workspace` / `join:project`, so this joins on
 * every `connect` (a reconnected socket is a new server-side socket with no rooms). A `{joined:false}` ack
 * is a refusal, handled exactly like a 4403 frame: terminal.
 */
export function connectRealtime(ws: string, onEvent: (e: RealtimeEvent) => void, onState: (s: ConnectionState) => void): RealtimeHandle {
  // Every project room asked for since this connection object was made (one per workspace). It only grows: a project
  // visited earlier in the session is re-joined after each reconnect. The set is bounded by the workspace's project
  // count, and the gateway has no leave event, so a held room stays held until the workspace changes.
  const wanted = new Set<string>();
  const joined = new Set<string>();
  if (DATA_SOURCE === "api") {
    const url = process.env.NEXT_PUBLIC_NOMINARA_GATEWAY_URL;
    if (!url) {
      onState("polling");
      return { close: () => {}, joinProject: () => {}, joinedProjects: () => joined };
    }
    const socket = io(`${url}/rt`, { withCredentials: true, transports: ["websocket"] });
    // A 4403 `error` frame (or a refused join) is an authorization refusal, not a transport failure: it ends the socket for good.
    // `terminated` keeps the disconnect it causes (and any late connect_error) from degrading the pip to polling.
    let terminated = false;
    let inWorkspace = false;
    let reauthorising = false;
    const terminate = () => {
      if (terminated) return;
      terminated = true;
      socket.io.reconnection(false);
      socket.disconnect();
      onState("offline");
    };
    const degrade = () => {
      inWorkspace = false;
      joined.clear();
      if (!terminated) onState("polling");
    };
    const joinProject = (id: string) => {
      socket.emit("join:project", { project_id: id }, (ack: JoinAck) => {
        if (terminated) return;
        if (ack?.joined) joined.add(id);
        else terminate();
      });
    };
    socket.on("connect", () => {
      if (terminated) return;
      onState("live");
      inWorkspace = false;
      joined.clear();
      socket.emit("join:workspace", { workspace_id: ws }, (ack: JoinAck) => {
        if (terminated) return;
        if (!ack?.joined) return terminate();
        reauthorising = false;
        inWorkspace = true;
        for (const id of wanted) joinProject(id);
      });
    });
    socket.on("disconnect", degrade);
    socket.on("connect_error", degrade);
    for (const name of REALTIME_SUBSCRIPTIONS) {
      if (name === "error") continue;
      // A frame already queued when the socket was closed (a workspace switch, a refusal) must not land in what replaced it.
      socket.on(name, (data: Record<string, unknown>) => {
        if (!terminated) onEvent({ event: name, data });
      });
    }
    // `membership_changed` is the gateway asking this user's sockets to re-authorise (api-specification §11, security-and-tenancy
    // §7.4): it fires on ANY membership change, a role edit included. One fresh handshake re-runs the join chain; if that is
    // refused too (a second 4403 before the re-join was accepted, or {joined:false}) the refusal is real and terminal. Every
    // other 4403 is terminal at once.
    socket.on("error", (frame?: { close_code?: number; reason?: string | null }) => {
      if (frame?.reason !== "membership_changed" || reauthorising || terminated) return terminate();
      reauthorising = true;
      degrade();
      socket.disconnect();
      socket.connect();
    });
    return {
      close: () => {
        terminated = true;
        socket.disconnect();
      },
      joinProject: (id) => {
        if (wanted.has(id)) return;
        wanted.add(id);
        if (inWorkspace && !terminated) joinProject(id);
      },
      joinedProjects: () => joined,
    };
  }
  const es = new EventSource("/api/demo/events");
  es.onopen = () => onState("live");
  es.onerror = () => onState("polling");
  // "error" is EventSource's own transport event on this stand-in; the demo stream never sends the 4403 frame.
  for (const name of REALTIME_SUBSCRIPTIONS.filter((n) => n !== "error")) es.addEventListener(name, (m) => onEvent({ event: name, data: JSON.parse((m as MessageEvent).data) }));
  // The stand-in has no rooms: every project the route has opened counts as joined.
  return { close: () => es.close(), joinProject: (id) => void wanted.add(id), joinedProjects: () => wanted };
}
