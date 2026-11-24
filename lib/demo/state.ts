/**
 * DEMO ONLY. In-memory state behind the demo backend. Lives on the dev server (one process), kept
 * on globalThis so hot reloads do not reset it. Restart `pnpm dev` to reset the demo.
 */
import "./clock";
import { loadedStamp } from "./stamp";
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
  /** Discovered fields the operator accepted (STORY-088); they leave low_confidence_fields. */
  confirmedFields?: string[];
  /** Fields the operator overrode with their own value (`user_edited: true`): an accept keeps the machine's value and is not an edit. */
  editedFields?: string[];
  /** The business category the project holds (STORY-189), or null when it has none. A discovered low-confidence category is not held until confirmed. */
  categorySlug?: string | null;
  promptsActive: number;
  promptsCap: number;
  promptsGenerated: number;
  createdAt: number;
  competitors: { name: string; base: number; drift: number }[];
  /** Verticals given at creation (STORY-088). Absent on a seeded project, whose context is treated as complete. */
  verticals?: string[];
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
  /** STORY-096 AC3 / STORY-185: a retention-shortening deferral in force: nothing is purged before `notBefore`; `from` is the plan whose windows still apply until then. */
  retentionDeferral?: { notBefore: string; fromPlan: Tier };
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
  /** Demo fixture: this run ends `failed` with every engine degraded (a project whose domain starts with `degraded.`), so the free retry can be seen. */
  degrade?: boolean;
  /** The failed first run this run is the free retry of (STORY-195 AC4). */
  retryOf?: string;
}

/** One demo prompt-generation pass. `result` is built at request time; `prompts` reach the project when `readyAt` passes. */
export interface DemoGeneration {
  id: string;
  workspaceId: string;
  projectId: string;
  requestedAt: number;
  readyAt: number;
  result: NonNullable<import("@/lib/api/contract").PromptGeneration["result"]>;
  prompts: import("./prompts").DemoPrompt[];
  committed: boolean;
}

export type DemoEvent = { event: string; data: Record<string, unknown> };

export interface DemoState {
  users: Map<string, DemoUser>;
  sessions: Map<string, { userId: string; workspaceId: string | null; /** ms epoch of the last strong authentication (step-up window). */ strongAt?: number; /** STORY-096: ms epoch of sign-in, of the last sign-in or refresh, and the raw User-Agent (never returned). */ /** A fixture device, listed always; a login session is listed only while it is the caller's current one. */ seeded?: boolean; id?: string; createdAt?: number; lastActiveAt?: number; ua?: string | null }>;
  workspaces: Map<string, DemoWorkspace>;
  wallets: Map<string, DemoWallet>;
  projects: Map<string, DemoProject>;
  runs: Map<string, DemoRun>;
  toolRuns: Map<string, ToolRun[]>;
  /** Stored tool snapshots by run id (the timeline row lives in `toolRuns`). */
  toolDetails: Map<string, ToolRunDetail>;
  /** Capture-backed tool runs per workspace per UTC day (credits.lookups_per_day_max). */
  dailyLookups: Map<string, number>;
  /** Command-bar parses per workspace per UTC day (credits.nlp_parses_per_day_max); counted, not enforced, in the demo. */
  dailyNlpParses: Map<string, number>;
  /** Prompt generations (decision 95a): a pass is a background job; the demo settles it a moment after the request. Prompts are written when it settles. */
  generations: Map<string, DemoGeneration>;
  ledgers: Map<string, Record<string, unknown>[]>;
  listeners: Map<string, Set<(e: DemoEvent) => void>>;
  /** Credit-pack purchases awaiting their (simulated) webhook, by purchase id. */
  /** Plan changes awaiting their (simulated) checkout webhook, by workspace id (STORY-075a). */
  planChanges: Map<string, { plan: Tier; settleAt: number }>;
  purchases: Map<string, { wsId: string; settleAt: number; key: string; credits: number; price_usd: string }>;
  /** Support-access grants per workspace (the ops CLI's table; there is no HTTP route that writes it). */
  supportGrants: Map<string, { id: string; scope: "metadata" | "findings" | "full"; allow_write: boolean; ticket_ref: string; justification: string; expires_at: string; created_at: string; revoked_at: string | null }[]>;
}

const g = globalThis as typeof globalThis & { __nominaraDemo?: DemoState };

export function state(): DemoState {
  if (!g.__nominaraDemo) {
    loadedStamp(); // what this state is built from, for the pixel spec to compare (STORY-196)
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
      dailyNlpParses: new Map(),
      generations: new Map(),
      ledgers: new Map(),
      listeners: new Map(),
      purchases: new Map(),
      planChanges: new Map(),
      supportGrants: new Map(),
    };
    seed(g.__nominaraDemo);
  }
  return g.__nominaraDemo;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * NEW-A-16: the demo state is keyed by demo project ids, but an api-mode session names REAL project
 * ids. When an allow-listed demo route is asked about a project it has never seen, it seeds one
 * under that id (a copy of the Stripe Payments demo project, so every demo analysis has something to
 * read) in the seeded workspace. Returns null for anything that is not a UUID.
 */
export function hybridProject(id: string): DemoProject | null {
  if (!UUID.test(id)) return null;
  const s = state();
  const known = s.projects.get(id);
  if (known) return known;
  const template = [...s.projects.values()].find((p) => p.slug === "stripe-payments");
  if (!template) return null;
  const copy = structuredClone(template);
  copy.id = id;
  copy.name = "Your project (demo data)";
  s.projects.set(id, copy);
  return copy;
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
