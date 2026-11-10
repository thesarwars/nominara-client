import { createContext, useContext } from "react";
import type { ApiResult, PortalGrowthMap, PortalMatrix, PortalSources, PortalTasks } from "@/lib/api/contract";

/**
 * Where the portal tree reads its tab data from. The client portal supplies the share-token reads; the theme editor's preview supplies
 * labelled sample data so the SAME component tree renders without a share session. Reads only: nothing here can write.
 */
export type PortalReads = {
  /** Prefix of the TanStack keys, so a preview never shares a cache entry with a real portal read. */
  scope: string;
  growthMap: (projectId: string, timeframe: string) => Promise<ApiResult<PortalGrowthMap>>;
  matrix: (projectId: string, timeframe: string) => Promise<ApiResult<PortalMatrix>>;
  sources: (projectId: string, timeframe?: string) => Promise<ApiResult<PortalSources>>;
  tasks: (projectId: string) => Promise<ApiResult<PortalTasks>>;
};

export const PortalReadsContext = createContext<PortalReads | null>(null);

export function usePortalReads(): PortalReads {
  const reads = useContext(PortalReadsContext);
  if (!reads) throw new Error("The portal tree needs a PortalReadsContext provider.");
  return reads;
}
