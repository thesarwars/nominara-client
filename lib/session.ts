"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Entitlements, Wallet, WalletHeaders } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { getAccessGrants, getEntitlements, getMe, getWallet, listWorkspaces } from "@/lib/api/session";
import { getWorkspace } from "@/lib/api/settings";
import { qk, STALE } from "@/lib/query/keys";

/** The active workspace is the `ws` claim of the session, reported by GET /me. */
export function useMe() {
  return useQuery({ queryKey: qk.me(), queryFn: async () => unwrap(await getMe()), staleTime: STALE.session });
}

export function useWorkspaceId(): string | null {
  return useMe().data?.active_workspace_id ?? null;
}

export function useWorkspaces() {
  return useQuery({ queryKey: qk.workspaces(), queryFn: async () => unwrap(await listWorkspaces()), staleTime: STALE.session });
}

/** GET /workspaces/{id} plus the ETag a later PATCH must echo as If-Match; the settings screen shares this cache. */
export function useWorkspaceDetail(ws: string | null) {
  return useQuery({
    queryKey: qk.workspace(ws ?? ""),
    queryFn: async () => {
      const r = await getWorkspace(ws!);
      return { detail: unwrap(r), etag: r.ok ? r.etag : undefined };
    },
    enabled: !!ws,
    staleTime: STALE.session,
  });
}

/**
 * NFR-UI-06: timestamps render in the WORKSPACE timezone (Settings → Workspace), with UTC in the tooltip. Not the
 * user's profile timezone from /me — that one is personal and stays UTC unless the user sets it.
 */
export function useWorkspaceTimezone(): string {
  return useWorkspaceDetail(useWorkspaceId()).data?.detail.timezone ?? "UTC";
}

/** Pushes wallet response headers into the wallet cache (NFR-UI-09: never by polling). */
export function useWalletSink(ws: string | null) {
  const qc = useQueryClient();
  return useCallback(
    (h: WalletHeaders) => {
      if (!ws) return;
      qc.setQueryData(qk.wallet(ws), (old: Wallet | undefined) => (old ? { ...old, available: h.available, reserved: h.reserved } : old));
    },
    [qc, ws],
  );
}

export function useEntitlements(ws: string | null) {
  return useQuery({ queryKey: qk.entitlements(ws ?? ""), queryFn: async () => unwrap(await getEntitlements()), enabled: !!ws, staleTime: STALE.session });
}

export function useWallet(ws: string | null) {
  return useQuery({ queryKey: qk.wallet(ws ?? ""), queryFn: async () => unwrap(await getWallet()), enabled: !!ws, staleTime: STALE.wallet });
}

/** Typed read of one resolved entitlement. Non-live keys read as absent (FR-CRD-20). */
export function ent(e: Entitlements | undefined, key: string): number | boolean | string | null | undefined {
  const row = (e?.entitlements as Record<string, { value: number | boolean | string | null; live: boolean }> | undefined)?.[key];
  if (!row || !row.live) return undefined;
  return row.value;
}

export function entNumber(e: Entitlements | undefined, key: string): number | null {
  const v = ent(e, key);
  return typeof v === "number" ? v : null;
}

/**
 * Active support-access grants (NEW-D-5). The server returns only active ones; the select also drops one
 * that has expired since the fetch, so the banner never outlives its grant by a stale cache.
 */
export function useActiveGrants(ws: string | null) {
  return useQuery({
    queryKey: qk.accessGrants(ws ?? ""),
    queryFn: async () => unwrap(await getAccessGrants()),
    enabled: !!ws,
    staleTime: 60_000,
    select: (gs) => gs.filter((g) => Date.parse(g.expires_at) > Date.now()),
  });
}
