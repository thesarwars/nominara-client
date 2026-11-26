"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { ApiResult, NotificationList, NotificationPreferences } from "@/lib/api/contract";
import { getNotificationPreferences, listNotifications, markAllNotificationsRead, markNotificationRead, updateNotificationPreferences } from "@/lib/api/notifications";
import { fmtDateTime } from "@/lib/format";
import { notificationHref } from "@/lib/notifications/links";
import { qk } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";
import { Pop } from "@/components/ui/Overlay";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";

/**
 * STORY-068 — the notification centre behind the top bar's bell (ui-ux §1).
 *
 * The INBOX is the server's (GET /v1/workspaces/{id}/notifications): its read state is per user and lives in the API, so
 * one teammate reading never clears it for another (AC8), and nothing here keeps a read flag of its own. The bell's count
 * is the server's `unread_count` plus this session's live notices (scan completed, new task), which are a UI log only.
 * Every alert links to the surface that diagnoses it with its filters applied (AC13). A failed load says so; it never
 * reads as "nothing new". The inbox is refreshed every minute and when the window regains focus.
 */
const REFRESH_MS = 60_000;

const SEVERITY_LABEL = { critical: "Critical", warning: "Warning", info: "Info" } as const;
const CADENCE_LABEL = { weekly: "Weekly", daily: "Daily", off: "Off" } as const;

async function unwrap<T>(result: Promise<ApiResult<T>>): Promise<T> {
  const r = await result;
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
}

/** `tz`: the workspace timezone the times render in (NFR-UI-06); the top bar already holds it. */
export function NotificationBell({ ws, tz = "UTC" }: { ws: string | null; tz?: string }) {
  const qc = useQueryClient();
  const notices = useLiveStore((s) => s.notices);
  const markLocalRead = useLiveStore((s) => s.markAllRead);
  // No workspace yet (the session is still loading): the bell shows this session's live notices only.
  const key = ws ?? "";
  const inbox = useQuery({ queryKey: qk.notifications(key), queryFn: () => unwrap(listNotifications(key)), enabled: ws !== null, refetchInterval: REFRESH_MS, refetchOnWindowFocus: true });
  const prefs = useQuery({ queryKey: qk.notificationPreferences(key), queryFn: () => unwrap(getNotificationPreferences(key)), enabled: ws !== null });

  const settleInbox = (unread: number, id?: string) =>
    qc.setQueryData<NotificationList>(qk.notifications(key), (old) =>
      old ? { unread_count: unread, notifications: old.notifications.map((n) => (id === undefined || n.id === id ? { ...n, read: true, read_at: n.read_at ?? new Date().toISOString() } : n)) } : old,
    );
  const readOne = useMutation({ mutationFn: (id: string) => unwrap(markNotificationRead(key, id)), onSuccess: (r) => settleInbox(r.unread_count, r.id) });
  const readAll = useMutation({ mutationFn: () => unwrap(markAllNotificationsRead(key)), onSuccess: (r) => settleInbox(r.unread_count) });
  const setCadence = useMutation({
    mutationFn: (cadence: NotificationPreferences["digest_cadence"]) => unwrap(updateNotificationPreferences(key, cadence)),
    onSuccess: (next) => qc.setQueryData(qk.notificationPreferences(key), next),
  });

  const serverUnread = inbox.data?.unread_count ?? 0;
  const localUnread = notices.filter((n) => !n.read).length;
  const unread = serverUnread + localUnread;
  const items = inbox.data?.notifications ?? [];

  return (
    <Pop
      align="end"
      className="w-80 max-w-[calc(100vw-32px)] p-0"
      trigger={
        <button type="button" aria-label={`Notifications, ${unread} unread`} className="relative grid size-9 place-items-center rounded-md border border-line bg-surface text-fg-2 hover:bg-surface-2" onClick={() => setTimeout(markLocalRead, 1500)}>
          <Icon name="bell" size={17} />
          {unread > 0 && <span className="tnum absolute -top-1.5 -right-1.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 font-mono text-3xs font-semibold text-on-primary">{unread}</span>}
        </button>
      }
    >
      <div>
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <p className="text-xs/inherit font-semibold text-fg">Notifications</p>
          {serverUnread > 0 && (
            <button type="button" className="text-xs/inherit text-primary-ink hover:underline disabled:text-subtle" disabled={readAll.isPending} onClick={() => readAll.mutate()}>
              Mark all read
            </button>
          )}
        </div>
        {ws !== null && inbox.isPending ? (
          <p className="px-3 py-4 text-ui text-muted">Loading notifications…</p>
        ) : inbox.isError ? (
          <div className="px-3 py-4 text-ui text-muted">
            <p>Notifications could not be loaded.</p>
            <button type="button" className="mt-1 text-primary-ink hover:underline" onClick={() => void inbox.refetch()}>
              Retry
            </button>
          </div>
        ) : items.length === 0 && notices.length === 0 ? (
          <p className="px-3 py-4 text-ui text-muted">Nothing new. Alerts, completed scans and new tasks appear here.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {items.map((n) => {
              const href = notificationHref(n.deep_link);
              const title = (
                <span className="flex items-start gap-1.5">
                  {!n.read && (
                    <>
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                      <span className="sr-only">Unread</span>
                    </>
                  )}
                  <span className={cx("text-ui text-fg", !n.read && "font-medium")}>{n.title}</span>
                </span>
              );
              return (
                <li key={n.id} className="px-3 py-2">
                  {href ? (
                    <Link href={href} className="block hover:underline" onClick={() => !n.read && readOne.mutate(n.id)}>
                      {title}
                    </Link>
                  ) : (
                    <button type="button" className="block text-left" onClick={() => !n.read && readOne.mutate(n.id)}>
                      {title}
                    </button>
                  )}
                  {n.body && <p className="text-xs/inherit text-muted">{n.body}</p>}
                  <p className="text-2xs text-subtle">
                    <span className={cx("font-medium", n.severity === "critical" ? "text-critical" : n.severity === "warning" ? "text-warn" : "text-muted")}>{SEVERITY_LABEL[n.severity]}</span>
                    {" · "}
                    {fmtDateTime(n.created_at, tz)}
                  </p>
                </li>
              );
            })}
            {notices.map((n) => (
              <li key={n.id} className="px-3 py-2">
                <p className="text-ui font-medium text-fg">{n.title}</p>
                {n.body && <p className="text-xs/inherit text-muted">{n.body}</p>}
                {n.href && (
                  <Link href={n.href} className="text-xs/inherit text-primary-ink hover:underline">
                    Open
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs/inherit text-muted">
          <label htmlFor={`digest-${key}`}>Email digest</label>
          {prefs.data ? (
            <Select
              id={`digest-${key}`}
              value={prefs.data.digest_cadence}
              disabled={setCadence.isPending}
              onChange={(e) => setCadence.mutate(e.target.value as NotificationPreferences["digest_cadence"])}
            >
              {(["weekly", "daily", "off"] as const).map((c) => (
                <option key={c} value={c}>
                  {CADENCE_LABEL[c]}
                </option>
              ))}
            </Select>
          ) : (
            <span>{prefs.isError ? "Unavailable" : "Loading…"}</span>
          )}
        </div>
      </div>
    </Pop>
  );
}
