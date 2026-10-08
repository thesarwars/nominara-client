"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from "@/components/feedback/Toaster";
import type { Me, Wallet } from "@/lib/api/contract";
import { ApiError, setWalletListener } from "@/lib/api/errors";
import { qk } from "@/lib/query/keys";

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
          },
        },
      }),
  );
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
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}
