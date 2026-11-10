/** DEMO ONLY. STORY-068 — the caller's inbox and digest preference (api-specification.md "Notifications"), with per-user read state. */
import type { Notification, NotificationPreferences } from "@/lib/api/contract";
import { json, problem, workspaceOf, type Ctx, type Route } from "../http";
import { state, type DemoWorkspace } from "../state";

type Cadence = NotificationPreferences["digest_cadence"];
interface DemoNote extends Omit<Notification, "read" | "read_at" | "audience"> {
  userId: string | null;
}
type Ext = DemoWorkspace & { notes?: DemoNote[]; noteReads?: Map<string, string>; digestCadence?: Map<string, Cadence>; sentimentAlerts?: Map<string, boolean> };

const HOUR = 3_600_000;

/** A small, honest inbox: what the alert catalog raises for the demo's projects (the whole demo is labelled demo data). */
function notesOf(ws: Ext): DemoNote[] {
  if (ws.notes) return ws.notes;
  const project = [...state().projects.values()].find((p) => p.workspaceId === ws.id);
  const pid = project?.id ?? null;
  const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString();
  const projectLink = (section: string, query: Record<string, string>) => (pid ? { path: `/p/${pid}/${section}`, query } : null);
  ws.notes = [
    { id: crypto.randomUUID(), userId: null, project_id: pid, kind: "alert.displacement_detected", severity: "critical", title: "A high-impact displacement on chatgpt", body: "The brand lost its place in an answer on chatgpt (impact 72 of 100). The recovery plan shows what to do next.", deep_link: projectLink("competitors", {}), task_id: null, created_at: at(3) },
    { id: crypto.randomUUID(), userId: null, project_id: pid, kind: "alert.sov_drop_engine", severity: "warning", title: "Share of voice dropped on gemini", body: "Down 18% over 7 days against the 7 days before.", deep_link: projectLink("prompts", { engines: "gemini", sort: "worst", tf: "7d" }), task_id: null, created_at: at(26) },
    { id: crypto.randomUUID(), userId: null, project_id: null, kind: "usage.quota_threshold", severity: "warning", title: "80% of this cycle's PDF export allowance is used", body: "The allowance resets at the start of the next billing cycle.", deep_link: { path: "/settings/plan", query: {} }, task_id: null, created_at: at(50) },
  ];
  return ws.notes;
}

const readsOf = (ws: Ext) => (ws.noteReads ??= new Map());
const readKey = (noteId: string, userId: string) => `${noteId}|${userId}`;

function visible(ws: Ext, userId: string): DemoNote[] {
  return notesOf(ws).filter((n) => n.userId === null || n.userId === userId);
}

function wire(ws: Ext, userId: string, n: DemoNote): Notification {
  const readAt = readsOf(ws).get(readKey(n.id, userId)) ?? null;
  const { userId: owner, ...rest } = n;
  return { ...rest, audience: owner === null ? "workspace" : "user", read: readAt !== null, read_at: readAt };
}

function unread(ws: Ext, userId: string): number {
  return visible(ws, userId).filter((n) => !readsOf(ws).has(readKey(n.id, userId))).length;
}

function inbox(ctx: Ctx, wsId: string): { ws: Ext; userId: string } | Response {
  const ws = workspaceOf(ctx) as Ext | null;
  if (!ws || ws.id !== wsId || !ctx.userId) return problem(404, "not_found", "Workspace not found.");
  return { ws, userId: ctx.userId };
}

function cadenceOf(ws: Ext, userId: string): NotificationPreferences {
  const stored = (ws.digestCadence ??= new Map()).get(userId);
  const role = ws.members.find((m) => m.userId === userId)?.role ?? "viewer";
  const fallback: Cadence = role === "owner" || role === "admin" || role === "manager" ? "weekly" : "off";
  return { digest_cadence: stored ?? fallback, is_default: stored === undefined, sentiment_alerts: (ws.sentimentAlerts ??= new Map()).get(userId) ?? true };
}

export const notificationRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/workspaces\/([^/]+)\/notifications$/,
    (ctx, m) => {
      const found = inbox(ctx, m[1]!);
      if (found instanceof Response) return found;
      const { ws, userId } = found;
      const onlyUnread = ctx.url.searchParams.get("unread") === "true";
      const rows = visible(ws, userId)
        .map((n) => wire(ws, userId, n))
        .filter((n) => !onlyUnread || !n.read)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const limit = Math.min(200, Math.max(1, Number(ctx.url.searchParams.get("limit")) || 50));
      return json({ notifications: rows.slice(0, limit), unread_count: unread(ws, userId) }, 200, {}, { cursor_next: null, has_more: rows.length > limit, limit });
    },
  ],
  [
    "POST",
    /^\/v1\/workspaces\/([^/]+)\/notifications\/read-all$/,
    (ctx, m) => {
      const found = inbox(ctx, m[1]!);
      if (found instanceof Response) return found;
      const { ws, userId } = found;
      let marked = 0;
      for (const n of visible(ws, userId)) {
        if (readsOf(ws).has(readKey(n.id, userId))) continue;
        readsOf(ws).set(readKey(n.id, userId), new Date().toISOString());
        marked += 1;
      }
      return json({ marked, unread_count: unread(ws, userId) });
    },
  ],
  [
    "POST",
    /^\/v1\/workspaces\/([^/]+)\/notifications\/([^/]+)\/read$/,
    (ctx, m) => {
      const found = inbox(ctx, m[1]!);
      if (found instanceof Response) return found;
      const { ws, userId } = found;
      const note = visible(ws, userId).find((n) => n.id === m[2]);
      if (!note) return problem(404, "not_found", "No such notification.");
      const key = readKey(note.id, userId);
      if (!readsOf(ws).has(key)) readsOf(ws).set(key, new Date().toISOString());
      return json({ id: note.id, read_at: readsOf(ws).get(key)!, unread_count: unread(ws, userId) });
    },
  ],
  [
    "GET",
    /^\/v1\/workspaces\/([^/]+)\/notification-preferences$/,
    (ctx, m) => {
      const found = inbox(ctx, m[1]!);
      if (found instanceof Response) return found;
      return json(cadenceOf(found.ws, found.userId));
    },
  ],
  [
    "PATCH",
    /^\/v1\/workspaces\/([^/]+)\/notification-preferences$/,
    (ctx, m) => {
      const found = inbox(ctx, m[1]!);
      if (found instanceof Response) return found;
      const body = (ctx.body ?? {}) as { digest_cadence?: unknown; sentiment_alerts?: unknown };
      if (body.digest_cadence === undefined && body.sentiment_alerts === undefined) return problem(400, "validation_failed", "Set digest_cadence, sentiment_alerts or both.");
      // Each is optional and independent: omitted leaves it as it is; null returns it to its default (weekly by role; sentiment alerts on).
      if (body.digest_cadence !== undefined) {
        const next = body.digest_cadence;
        if (next !== null && next !== "off" && next !== "daily" && next !== "weekly") return problem(400, "validation_failed", "digest_cadence must be off, daily, weekly or null.");
        const map = (found.ws.digestCadence ??= new Map());
        if (next === null) map.delete(found.userId);
        else map.set(found.userId, next);
      }
      if (body.sentiment_alerts !== undefined) {
        const next = body.sentiment_alerts;
        if (next !== null && typeof next !== "boolean") return problem(400, "validation_failed", "sentiment_alerts must be true, false or null.");
        const map = (found.ws.sentimentAlerts ??= new Map());
        if (next === null) map.delete(found.userId);
        else map.set(found.userId, next);
      }
      return json(cadenceOf(found.ws, found.userId));
    },
  ],
];
