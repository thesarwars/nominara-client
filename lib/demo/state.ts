/**
 * DEMO ONLY. In-memory state behind the demo backend. Lives on the dev server (one process), kept
 * on globalThis so hot reloads do not reset it. Restart `pnpm dev` to reset the demo.
 */
import type { Severity, ToolRun, ToolRunDetail } from "@/lib/api/pending";
import type { Lever, Persona } from "@/lib/api/contract";
import type { Run } from "@/lib/api/contract";
import type { Tier } from "./plans";
import { seed } from "./seed";

export interface EngineProfile {
  score: number;
  delta: number | null;
}

/** The measured state of a project — null until its first run completes. */
export interface Profile {
  n: number;
  blendedDelta: number | null;
  engines: Record<string, EngineProfile>;
  presence: number;
  presenceDelta: number | null;
  sov: number;
  sovDelta: number | null;
  sentiment: number | null;
  sentimentDelta: number | null;
  citations: number;
  owned: number;
  citationShare: number;
  citationShareDelta: number | null;
  rendering: number | null;
  renderingDelta: number | null;
  /** Start value of the 90-day brand series. */
  startScore: number;
  levers: Lever[];
  tasks: Record<Severity, number>;
  attributes: Record<string, boolean>;
}

export interface DemoProject {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  rootUrl: string;
  rootDomain: string;
  status: "initializing" | "active";
  discoveryStatus: "pending" | "running" | "completed" | "partial" | "failed";
  discoveryDoneAt: number;
  promptsActive: number;
  promptsCap: number;
  promptsGenerated: number;
  createdAt: number;
  competitors: { name: string; base: number; drift: number }[];
  topics: { topic_id: string; label: string; prompt_count: number }[];
  profile: Profile | null;
  lastRunAt: number | null;
  seed: number;
}

export interface DemoUser {
  id: string;
  email: string;
  name: string;
  persona: Persona | null;
}

export interface DemoWorkspace {
  id: string;
  name: string;
  slug: string;
  orgType: "in_house" | "agency";
  region: "us-east-1" | "eu-central-1";
  timezone: string;
  plan: Tier;
  createdAt: number;
  members: { userId: string; role: "owner" | "admin" | "manager" | "analyst" | "viewer" }[];
  invitations: { id: string; email: string; role: string; status: "pending" }[];
}

export interface DemoWallet {
  included: number;
  purchased: number;
  reserved: number;
  cycleEnd: string;
}

export interface DemoRun {
  run: Run;
  workspaceId: string;
  queuedAt: number;
  startsAt: number;
  durationMs: number;
  reservation: number;
  settled: boolean;
}

export type DemoEvent = { event: string; data: Record<string, unknown> };

export interface DemoState {
  users: Map<string, DemoUser>;
  sessions: Map<string, { userId: string; workspaceId: string | null; /** ms epoch of the last strong authentication (step-up window). */ strongAt?: number }>;
  workspaces: Map<string, DemoWorkspace>;
  wallets: Map<string, DemoWallet>;
  projects: Map<string, DemoProject>;
  runs: Map<string, DemoRun>;
  toolRuns: Map<string, ToolRun[]>;
  /** Stored tool snapshots by run id (the timeline row lives in `toolRuns`). */
  toolDetails: Map<string, ToolRunDetail>;
  /** Capture-backed tool runs per workspace per UTC day (credits.lookups_per_day_max). */
  dailyLookups: Map<string, number>;
  ledgers: Map<string, Record<string, unknown>[]>;
  listeners: Map<string, Set<(e: DemoEvent) => void>>;
  /** Credit-pack purchases awaiting their (simulated) webhook, by purchase id. */
  purchases: Map<string, { wsId: string; settleAt: number; key: string; credits: number; price_usd: string }>;
  /** Support-access grants per workspace (the ops CLI's table; there is no HTTP route that writes it). */
  supportGrants: Map<string, { id: string; scope: "metadata" | "findings" | "full"; allow_write: boolean; ticket_ref: string; justification: string; expires_at: string; created_at: string; revoked_at: string | null }[]>;
}

const g = globalThis as typeof globalThis & { __nominaraDemo?: DemoState };

export function state(): DemoState {
  if (!g.__nominaraDemo) {
    g.__nominaraDemo = {
      users: new Map(),
      sessions: new Map(),
      workspaces: new Map(),
      wallets: new Map(),
      projects: new Map(),
      runs: new Map(),
      toolRuns: new Map(),
      toolDetails: new Map(),
      dailyLookups: new Map(),
      ledgers: new Map(),
      listeners: new Map(),
      purchases: new Map(),
      supportGrants: new Map(),
    };
    seed(g.__nominaraDemo);
  }
  return g.__nominaraDemo;
}

export function emit(workspaceId: string, event: string, data: Record<string, unknown>) {
  for (const l of state().listeners.get(workspaceId) ?? []) l({ event, data });
}

export function subscribe(workspaceId: string, fn: (e: DemoEvent) => void): () => void {
  const s = state();
  const set = s.listeners.get(workspaceId) ?? new Set();
  set.add(fn);
  s.listeners.set(workspaceId, set);
  return () => set.delete(fn);
}

export function available(w: DemoWallet): number {
  return w.included + w.purchased - w.reserved;
}
