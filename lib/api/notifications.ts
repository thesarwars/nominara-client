"use server";

import type { ApiResult, MarkAllNotificationsReadResult, MarkNotificationReadResult, NotificationList, NotificationPreferences } from "./contract";
import { client, params, settle } from "./transport";

/**
 * STORY-068 — the caller's inbox (api-specification.md "Notifications"). Read state is the SERVER's, per user: nothing here
 * keeps a read flag of its own. The first page is the bell's (newest first); `unread_count` spans the whole inbox.
 */
export async function listNotifications(ws: string): Promise<ApiResult<NotificationList>> {
  return settle((await client()).GET("/v1/workspaces/{id}/notifications", params({ id: ws }, { limit: "30" })));
}

export async function markNotificationRead(ws: string, id: string): Promise<ApiResult<MarkNotificationReadResult>> {
  return settle((await client()).POST("/v1/workspaces/{id}/notifications/{notificationId}/read", params({ id: ws, notificationId: id })));
}

export async function markAllNotificationsRead(ws: string): Promise<ApiResult<MarkAllNotificationsReadResult>> {
  return settle((await client()).POST("/v1/workspaces/{id}/notifications/read-all", params({ id: ws })));
}

/** The caller's OWN email digest cadence (owner decision 2026-10-23: weekly by default for owners, admins and managers). */
export async function getNotificationPreferences(ws: string): Promise<ApiResult<NotificationPreferences>> {
  return settle((await client()).GET("/v1/workspaces/{id}/notification-preferences", params({ id: ws })));
}

/** `null` returns the caller to their role's default. */
export async function updateNotificationPreferences(ws: string, cadence: NotificationPreferences["digest_cadence"] | null): Promise<ApiResult<NotificationPreferences>> {
  return settle((await client()).PATCH("/v1/workspaces/{id}/notification-preferences", { ...params({ id: ws }), body: { digest_cadence: cadence } }));
}

/**
 * The caller's OWN sentiment-alerts setting (STORY-195 AC5, owner decision 96a): off stops `alert.negative_spike` for this member in the email and the inbox. `null`
 * returns to the default, which is on. Sent alone: the digest cadence is left as it is. Only this member's row changes; no teammate's alerts do.
 */
export async function updateSentimentAlerts(ws: string, enabled: boolean | null): Promise<ApiResult<NotificationPreferences>> {
  return settle((await client()).PATCH("/v1/workspaces/{id}/notification-preferences", { ...params({ id: ws }), body: { sentiment_alerts: enabled } }));
}
