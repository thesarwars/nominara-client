"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "./persist";

export type ProjectSort = "visibility" | "name" | "recency" | "tasks";

/** ui-ux §2 — workspace UI state, persisted. Server data never lives here. */
interface WorkspaceState {
  activeWorkspaceId: string | null;
  sidebarCollapsed: boolean;
  projectSort: ProjectSort;
  theme: "light";
  /** null until the operator chooses: each surface then uses its own default (lib/design/density.ts). */
  density: "comfortable" | "compact" | null;
  /** Command Center controls, persisted per user and mirrored to the URL (FR-DASH-03). */
  dashboard: { engines: string[]; timeframe: "7d" | "30d" | "90d"; view: "grid" | "list" };
  setDashboard: (d: Partial<WorkspaceState["dashboard"]>) => void;
  setActiveWorkspace: (id: string | null) => void;
  toggleSidebar: () => void;
  setProjectSort: (s: ProjectSort) => void;
  setDensity: (d: "comfortable" | "compact") => void;
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      activeWorkspaceId: null,
      sidebarCollapsed: false,
      projectSort: "visibility",
      theme: "light",
      density: null,
      dashboard: { engines: [], timeframe: "30d", view: "grid" },
      setDashboard: (d) => set((s) => ({ dashboard: { ...s.dashboard, ...d } })),
      setActiveWorkspace: (activeWorkspaceId) => set({ activeWorkspaceId }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setProjectSort: (projectSort) => set({ projectSort }),
      setDensity: (density) => set({ density }),
    }),
    {
      name: "nominara.workspace",
      storage: safeStorage,
      version: 1,
      // v0 stored "comfortable" as its DEFAULT (no screen read or set density), so it is not a choice; only "compact" can have been chosen.
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<WorkspaceState>;
        return version < 1 && p.density === "comfortable" ? { ...p, density: null } : p;
      },
    },
  ),
);
