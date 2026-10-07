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

/** Client-only live state: connection pip, notification centre, degraded engines (from realtime). */
export interface RunProgressEvent {
  run_id: string;
  project_id: string;
  planned: number;
  captured: number;
  pct: number;
  eta_seconds: number;
  state: "running" | "completed" | "failed";
  failed_engines?: string[];
}

interface LiveState {
  connection: Connection;
  runs: Record<string, RunProgressEvent>;
  setRun: (r: RunProgressEvent) => void;
  notices: Notice[];
  degradedEngines: Record<string, string>;
  setConnection: (c: Connection) => void;
  notify: (n: Omit<Notice, "id" | "at" | "read">) => void;
  markAllRead: () => void;
  setEngineDegraded: (engine: string, since: string | null) => void;
  reset: () => void;
}

export const useLiveStore = create<LiveState>()((set) => ({
  connection: "offline",
  runs: {},
  setRun: (r) => set((s) => ({ runs: { ...s.runs, [r.project_id]: r } })),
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
      if (since) next[engine] = since;
      else delete next[engine];
      return { degradedEngines: next };
    }),
  reset: () => set({ notices: [], degradedEngines: {}, runs: {} }),
}));
