"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isDay } from "@/lib/filters/custom-range";
import { safeStorage } from "./persist";

export type Timeframe = "24h" | "7d" | "30d" | "90d" | "custom";

export interface ProjectFilters {
  timeframe: Timeframe;
  /** Empty = all enabled engines. */
  engines: string[];
  /** Empty = all topics. */
  topics: string[];
  /** The custom range (STORY-090 AC9), `YYYY-MM-DD`; meaningful only while `timeframe` is "custom". */
  from?: string;
  to?: string;
}

export const DEFAULT_FILTERS: ProjectFilters = { timeframe: "30d", engines: [], topics: [] };

/**
 * ui-ux §2 — filters persist PER PROJECT and mirror into the URL. The URL is the source of truth
 * on load (useProjectFilters reads it first); this store only remembers the last choice.
 */
interface FilterState {
  byProject: Record<string, ProjectFilters>;
  remember: (project: string, f: ProjectFilters) => void;
}

export const useFilterStore = create<FilterState>()(
  persist(
    (set) => ({
      byProject: {},
      remember: (project, f) => set((s) => ({ byProject: { ...s.byProject, [project]: f } })),
    }),
    { name: "nominara.filters", storage: safeStorage },
  ),
);

export function parseFilters(q: URLSearchParams): Partial<ProjectFilters> {
  const out: Partial<ProjectFilters> = {};
  const tf = q.get("tf");
  if (tf && ["24h", "7d", "30d", "90d", "custom"].includes(tf)) out.timeframe = tf as Timeframe;
  // A malformed date in an address is dropped, never trusted (lib/filters/custom-range).
  const from = q.get("from");
  if (from && isDay(from)) out.from = from;
  const to = q.get("to");
  if (to && isDay(to)) out.to = to;
  const e = q.get("engines");
  if (e !== null) out.engines = e ? e.split(",") : [];
  const t = q.get("topics");
  if (t !== null) out.topics = t ? t.split(",") : [];
  return out;
}

export function filtersToQuery(f: ProjectFilters): URLSearchParams {
  const q = new URLSearchParams();
  q.set("tf", f.timeframe);
  if (f.timeframe === "custom") {
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
  }
  if (f.engines.length) q.set("engines", f.engines.join(","));
  if (f.topics.length) q.set("topics", f.topics.join(","));
  return q;
}
