"use client";

import { create } from "zustand";

export type Connection = "live" | "polling" | "offline";

export interface Notice {
  id: string;
  title: string;
  body?: string;
  href?: string;
  at: string;
  read: boolean;
}

/**
 * A strictly increasing observation counter shared by the realtime push and the engine-status read (STORY-031, review round 3).
 * The two used to be ordered by two Date.now() reads, which land in the same millisecond, so the push's own re-read could never
 * be "newer" than the push. A counter cannot tie.
 */
let observations = 0;
export const nextObservation = (): number => ++observations;

/** One realtime `engine.degraded` push: the event's `since`, and its place in the observation order (a later status read outranks it). */
export interface DegradedPush {
  since: string;
  observedAt: number;
}

/** Client-only live state: connection pip, notification centre, degraded engines. Run progress lives in the query cache (lib/realtime/live-runs.ts). */
interface LiveState {
  connection: Connection;
  notices: Notice[];
  degradedEngines: Record<string, DegradedPush>;
  setConnection: (c: Connection) => void;
  notify: (n: Omit<Notice, "id" | "at" | "read">) => void;
  markAllRead: () => void;
  setEngineDegraded: (engine: string, since: string | null) => void;
  reset: () => void;
}

export const useLiveStore = create<LiveState>()((set) => ({
  connection: "offline",
  notices: [],
  degradedEngines: {},
  setConnection: (connection) => set({ connection }),
  notify: (n) =>
    set((s) => ({
      notices: [{ ...n, id: `${Date.now()}-${s.notices.length}`, at: new Date().toISOString(), read: false }, ...s.notices].slice(0, 50),
    })),
  markAllRead: () => set((s) => ({ notices: s.notices.map((n) => ({ ...n, read: true })) })),
  setEngineDegraded: (engine, since) =>
    set((s) => {
      const next = { ...s.degradedEngines };
      if (since) next[engine] = { since, observedAt: nextObservation() };
      else delete next[engine];
      return { degradedEngines: next };
    }),
  reset: () => set({ notices: [], degradedEngines: {} }),
}));
