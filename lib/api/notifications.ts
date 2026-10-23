"use server";
// STORY-068 RED stub.
import type { ApiResult, NotificationList } from "./contract";
export async function listNotifications(_ws: string): Promise<ApiResult<NotificationList>> {
  throw new Error("not implemented");
}
