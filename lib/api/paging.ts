import type { ApiResult } from "./contract";

/** A fetch-all list is bounded: a cursor that never ends is a degraded answer, not an endless loop. */
export const MAX_PAGES = 20;

/**
 * Follows `pagination.cursor_next` until the last page, for lists a screen needs whole (pickers,
 * the goal list, the share-link table). A failed page is the error: a silently shorter list is a
 * false answer. Lists that can grow without bound (audit log, access log) are paged by the screen.
 */
export async function readAllPages<T>(page: (cursor: string | undefined) => Promise<ApiResult<T[]>>, endless: string): Promise<ApiResult<T[]>> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < MAX_PAGES; n++) {
    const r = await page(cursor);
    if (!r.ok) return r;
    all.push(...r.data);
    if (!r.pagination?.has_more || !r.pagination.cursor_next) return { ...r, data: all };
    cursor = r.pagination.cursor_next;
  }
  return { ok: false, status: 503, error: { code: "degraded", message: endless, request_id: "" }, wallet: null };
}
