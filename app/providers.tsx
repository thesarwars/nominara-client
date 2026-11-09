"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from "@/components/feedback/Toaster";
import type { Me, Wallet } from "@/lib/api/contract";
import { ApiError, setWalletListener } from "@/lib/api/errors";
import { keepEntityIndexFresh } from "@/lib/command/entity-index";
import { POLL_MS, qk } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * The shell degrades to polling rather than going silent (STORY-086 Query AC5). While the connection is "polling" an
 * interval refetches ACTIVE queries that are already stale by their own surface's staleTime, so a 120 s Growth Map is not
 * hammered every tick. Never the wallet (NFR-UI-09: header- and event-driven), never a hidden tab, and never when the
 * connection is "offline": a 4403 is an authorization refusal, and polling around it would defeat it (STORY-123).
 */
export function PollingFallback() {
  const qc = useQueryClient();
  const connection = useLiveStore((s) => s.connection);
  useEffect(() => {
    if (connection !== "polling") return;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void qc.refetchQueries({ type: "active", stale: true, predicate: (q) => q.queryKey[2] !== "wallet" });
    }, POLL_MS);
    return () => clearInterval(id);
  }, [connection, qc]);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          refetchOnWindowFocus: false,
          retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
        },
      },
    });
    keepEntityIndexFresh(client); // STORY-085 AC3: the command bar's entity index follows the project, competitor, prompt and tool-run lists
    return client;
  });
  useEffect(() => {
    // The active workspace is read from the cached /me at the moment the response arrives, so a
    // response after a switch lands in the new workspace's wallet, never the old one.
    setWalletListener((h) => {
      const ws = qc.getQueryData<Me>(qk.me())?.active_workspace_id;
      if (!ws) return;
      qc.setQueryData(qk.wallet(ws), (old: Wallet | undefined) => (old ? { ...old, available: h.available, reserved: h.reserved } : old));
    });
    return () => setWalletListener(null);
  }, [qc]);
  return (
    <QueryClientProvider client={qc}>
      <PollingFallback />
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}
