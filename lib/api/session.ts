"use server";

import type { ApiResult, Entitlements, Wallet, WorkspaceList } from "./contract";
import type { AccessGrant, Me, Persona } from "./pending";
import { client, pending, settle } from "./transport";

export async function getMe(): Promise<ApiResult<Me>> {
  return pending<Me>("GET", "/me");
}

export async function savePersona(persona: Persona): Promise<ApiResult<Me>> {
  return pending<Me>("PATCH", "/me", { persona });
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

export async function getAccessGrants(): Promise<ApiResult<AccessGrant[]>> {
  return pending<AccessGrant[]>("GET", "/trust/access-grants");
}
