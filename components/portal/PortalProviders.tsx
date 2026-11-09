"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api/errors";

/**
 * The portal's only provider: server-state caching and nothing else. The product's `app/providers.tsx` carries the live-event
 * store, the wallet listener and the toaster, none of which a read-only client view may reach (STORY-099: the portal shares only
 * the design system with the product). A 4xx is an answer, not a fault, so it is not retried.
 */
export function PortalProviders({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2 } } }));
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
