"use server";

import type { AccessGrant, ApiResult, Entitlements, Wallet, WorkspaceList } from "./contract";
import type { Me, Persona } from "./contract";
import { client, params, settle } from "./transport";

export async function getMe(): Promise<ApiResult<Me>> {
  return settle((await client()).GET("/v1/me"));
}

export async function savePersona(persona: Persona): Promise<ApiResult<Me>> {
  return settle((await client()).PATCH("/v1/me", { body: { persona } }));
}

export async function listWorkspaces(): Promise<ApiResult<WorkspaceList>> {
  return settle((await client()).GET("/v1/workspaces"));
}

export async function getEntitlements(): Promise<ApiResult<Entitlements>> {
  return settle((await client()).GET("/v1/billing/entitlements"));
}

export async function getWallet(): Promise<ApiResult<Wallet>> {
  return settle((await client()).GET("/v1/billing/wallet"));
}

/** Active support grants only (revoked_at IS NULL AND expires_at > now()): the transparency read. */
export async function getAccessGrants(): Promise<ApiResult<AccessGrant[]>> {
  return settle((await client()).GET("/v1/trust/access-grants", params({}, { limit: "100" })));
}
