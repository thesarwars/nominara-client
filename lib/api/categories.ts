"use server";

import type { ApiResult, BusinessCategories, BusinessCategory } from "./contract";
import { client, settle } from "./transport";

/** GET /v1/business-categories (STORY-189): about 180 rows, ordered by slug, the same for every caller. Free. */
export async function listBusinessCategories(): Promise<ApiResult<BusinessCategory[]>> {
  const r = await settle<BusinessCategories>((await client()).GET("/v1/business-categories"));
  return r.ok ? { ...r, data: r.data.categories } : r;
}
