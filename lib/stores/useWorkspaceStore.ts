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
  density: "comfortable" | "compact";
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
      density: "comfortable",
      dashboard: { engines: [], timeframe: "30d", view: "grid" },
      setDashboard: (d) => set((s) => ({ dashboard: { ...s.dashboard, ...d } })),
      setActiveWorkspace: (activeWorkspaceId) => set({ activeWorkspaceId }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setProjectSort: (projectSort) => set({ projectSort }),
      setDensity: (density) => set({ density }),
    }),
    { name: "nominara.workspace", storage: safeStorage },
  ),
);
