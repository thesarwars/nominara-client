"use server";

import type { ApiResult, Entitlements, Wallet, WorkspaceList } from "./contract";
import type { AccessGrant } from "./pending";
import type { Me, Persona } from "./contract";
import { client, pending, settle } from "./transport";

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

export async function getAccessGrants(): Promise<ApiResult<AccessGrant[]>> {
  return pending<AccessGrant[]>("GET", "/trust/access-grants");
}
