"use server";

import type { ApiResult, PublicPlans } from "./contract";
import { client, settle } from "./transport";

/**
 * GET /v1/public/plans (STORY-103 AC8): the plans as the API publishes them, already filtered to live keys. Public and global, so
 * it needs no session and is the same for every workspace; the in-app comparison and the pricing page read this one body.
 */
export async function getPublicPlans(): Promise<ApiResult<PublicPlans>> {
  return settle((await client()).GET("/v1/public/plans"));
}
