/**
 * DEMO ONLY. Shared plumbing for the demo backend's route modules: envelope, problem details,
 * wallet headers, session helpers and the route type.
 */
import type { ErrorCode } from "@/lib/api/contract";
import { available, hybridProject, state, type DemoProject, type DemoWorkspace } from "./state";
import { parseList } from "./data";
import { planValue, type Tier } from "./plans";
import { hash } from "./random";

export const SESSION = "nominara_demo";
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export type Ctx = { req: Request; url: URL; userId: string | null; sid: string | null; workspaceId: string | null; body: unknown; /** An allow-listed route inside an api-mode session (lib/api/demo-served.ts). */ hybrid?: boolean };
export type Handler = (ctx: Ctx, m: string[]) => Response | Promise<Response>;

export const meta = () => ({ request_id: `req_${crypto.randomUUID().slice(0, 12)}`, scoring_version: "v1", computed_at: new Date().toISOString() });

export function json(data: unknown, status = 200, headers: HeadersInit = {}, pagination?: { cursor_next: string | null; has_more: boolean; limit: number }): Response {
  return new Response(JSON.stringify({ data, ...(pagination ? { pagination } : {}), meta: meta() }), { status, headers: { "content-type": "application/json", ...headers } });
}

/** A cursor-envelope list reply. The cursor is opaque to the client: here, the offset of the next row. */
export function jsonPage(items: unknown[], url: URL, defaultLimit = 50): Response {
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || defaultLimit));
  const raw = url.searchParams.get("cursor");
  const from = Number(raw ? atob(raw) : 0) || 0;
  const next = from + limit < items.length ? btoa(String(from + limit)) : null;
  return json(items.slice(from, from + limit), 200, {}, { cursor_next: next, has_more: next !== null, limit });
}

export function problem(status: number, code: ErrorCode, message: string, details?: Record<string, unknown>, remediation?: Record<string, unknown>): Response {
  return new Response(
    JSON.stringify({ type: `https://docs.nominara.com/errors/${code}`, title: code, status, detail: message, error: { code, message, details, remediation, request_id: meta().request_id } }),
    { status, headers: { "content-type": "application/problem+json" } },
  );
}

export function sessionCookie(sid: string | null): string {
  return sid ? `${SESSION}=${sid}; Path=/; HttpOnly; SameSite=Lax` : `${SESSION}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/**
 * DEMO credit-pack purchases. A purchase starts PENDING and settles after a short delay, the way the
 * verified Stripe webhook would: credits never land at purchase time (STORY-076a). Settlement is
 * applied lazily on the next wallet/ledger read.
 */
export const DEMO_SETTLE_MS = 1500;

export function startPurchase(wsId: string, pack: { key: string; credits: number; price_usd: string }): string {
  const id = crypto.randomUUID();
  state().purchases.set(id, { wsId, settleAt: Date.now() + DEMO_SETTLE_MS, key: pack.key, credits: pack.credits, price_usd: pack.price_usd });
  return id;
}

export function settleDuePurchases(wsId: string): void {
  for (const [id, p] of state().purchases) {
    if (p.wsId !== wsId || p.settleAt > Date.now()) continue;
    state().purchases.delete(id); // idempotent: a purchase settles once
    const w = state().wallets.get(wsId);
    if (!w) continue;
    w.purchased += p.credits;
    ledger(wsId, { entry_type: "purchase", action_code: null, credits: p.credits, reference_type: "credit_pack", reason: `${p.key} · $${p.price_usd}` });
  }
}

export function walletHeaders(wsId: string | null): Record<string, string> {
  if (!wsId) return {};
  settleDuePurchases(wsId);
  const s = state();
  const w = s.wallets.get(wsId);
  const ws = s.workspaces.get(wsId);
  if (!w || !ws) return {};
  return {
    "x-nominara-credits-available": String(available(w)),
    "x-nominara-credits-reserved": String(w.reserved),
    "x-nominara-credits-expiring": String(w.included),
    "x-nominara-credits-cycle-end": w.cycleEnd,
    "x-nominara-plan": ws.plan,
  };
}

export function signIn(userId: string, ua: string | null = null): string {
  const s = state();
  const sid = crypto.randomUUID();
  const first = [...s.workspaces.values()].find((w) => w.members.some((m) => m.userId === userId));
  const now = Date.now();
  s.sessions.set(sid, { id: crypto.randomUUID(), userId, workspaceId: first?.id ?? null, strongAt: now, createdAt: now, lastActiveAt: now, ua });
  return sid;
}

/** STORY-096: browser, OS and device class from a User-Agent, null where absent or not recognised. The header itself is never served. */
export function describeUserAgent(ua: string | null | undefined): { browser: string | null; os: string | null; device_type: "desktop" | "mobile" | "tablet" | null } {
  if (!ua) return { browser: null, os: null, device_type: null };
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  const device_type = /iPad|Tablet/.test(ua) ? "tablet" : /iPhone|Mobile/.test(ua) ? "mobile" : browser || os ? "desktop" : null;
  return { browser, os, device_type };
}

export function userByEmail(email: string, create: boolean): string | null {
  const s = state();
  const found = [...s.users.values()].find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (found) return found.id;
  if (!create) return null;
  const id = `u-${hash(email).toString(16)}`;
  s.users.set(id, { id, email, name: email.split("@")[0] ?? email, persona: null });
  return id;
}

export function workspaceOf(ctx: Ctx): DemoWorkspace | null {
  const ws = ctx.workspaceId ? (state().workspaces.get(ctx.workspaceId) ?? null) : null;
  if (ws) settleDuePlanChange(ws);
  return ws;
}

/**
 * DEMO plan changes (STORY-075a). Checkout does NOT change the plan: the change is applied after a short delay, the
 * way the verified Stripe webhook would, lazily on the next read of the workspace. Until then `plan_key` and
 * `entitlement_version` are what they were, so the return page has something real to wait for.
 */
export function startPlanChange(wsId: string, plan: Tier): void {
  state().planChanges.set(wsId, { plan, settleAt: Date.now() + DEMO_SETTLE_MS });
}

export function settleDuePlanChange(ws: DemoWorkspace): void {
  const c = state().planChanges.get(ws.id);
  if (!c || c.settleAt > Date.now()) return;
  state().planChanges.delete(ws.id); // a change settles once
  ws.plan = c.plan;
  const w = state().wallets.get(ws.id);
  if (w) w.included = Number(planValue(c.plan, "credits.included_per_cycle") ?? 0) || 0;
}

export function projectOf(ctx: Ctx, id: string): DemoProject | null {
  const p = state().projects.get(id) ?? (ctx.hybrid ? hybridProject(id) : null);
  return p && p.workspaceId === ctx.workspaceId ? p : null;
}

export function filters(url: URL) {
  return {
    timeframe: url.searchParams.get("timeframe") ?? "30d",
    engines: parseList(url.searchParams.get("engines")),
    topics: parseList(url.searchParams.get("topics")),
    ...(url.searchParams.get("from") ? { from: url.searchParams.get("from")! } : {}),
    ...(url.searchParams.get("to") ? { to: url.searchParams.get("to")! } : {}),
  };
}


export type Route = [string, RegExp, Handler, { auth?: boolean }?];

/** Records a ledger row (the demo's credit_ledger). */
export function ledger(wsId: string, entry: { entry_type: string; action_code: string | null; credits: number; project_id?: string | null; reference_type?: string | null; reason?: string | null }) {
  const s = state();
  const w = s.wallets.get(wsId);
  if (!w) return;
  const rows = s.ledgers.get(wsId) ?? [];
  rows.unshift({ ...entry, id: crypto.randomUUID(), occurred_at: new Date().toISOString(), included_after: w.included, purchased_after: w.purchased, reserved_after: w.reserved });
  s.ledgers.set(wsId, rows.slice(0, 500));
}

/** Debits a committed amount (included bucket first, then purchased), with a ledger row. */
export function debit(wsId: string, credits: number, action: string, projectId: string | null, referenceType: string) {
  const w = state().wallets.get(wsId);
  if (!w || credits <= 0) return;
  const fromIncluded = Math.min(w.included, credits);
  w.included -= fromIncluded;
  w.purchased -= credits - fromIncluded;
  ledger(wsId, { entry_type: "commit", action_code: action, credits: -credits, project_id: projectId, reference_type: referenceType });
}

export { available };

/** STORY-090 AC8: the API's judgement of `topics` (1-50 topic-cluster ids of THIS project): an unknown or foreign id is a 400 on `topics`, never a silently smaller selection. */
export function topicsRefusal(url: URL, p: { topics: { topic_id: string }[] }) {
  const raw = url.searchParams.get("topics");
  if (raw === null) return null;
  const ids = raw.split(",");
  const issue = (message: string) => problem(400, "validation_failed", message, { issues: [{ path: ["topics"], message }] });
  if (ids.length > 50) return issue("topics accepts at most 50 topic ids");
  const unknown = ids.find((id) => !p.topics.some((t) => t.topic_id === id));
  return unknown !== undefined ? issue(`unknown topic id: ${unknown || "(empty)"}`) : null;
}
