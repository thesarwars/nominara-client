"use client";

import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo } from "react";
import { DEFAULT_FILTERS, filtersToQuery, parseFilters, useFilterStore, type ProjectFilters } from "@/lib/stores/useFilterStore";
import { useShell } from "@/components/shell/useShell";

/** The project in the URL, resolved by slug from the workspace project list. */
export function useProject() {
  const { project: slug } = useParams<{ project: string }>();
  const shell = useShell();
  const project = useMemo(() => shell.projects.data?.find((p) => p.slug === slug || p.id === slug) ?? null, [shell.projects.data, slug]);
  return { slug, project, loading: shell.projects.isLoading, ...shell };
}

/**
 * Filters for every section of a project (FR-NAV-01). The URL is the source of truth on load;
 * the last choice per project is remembered and restored when the URL carries none.
 */
export function useProjectFilters(slug: string) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stored = useFilterStore((s) => s.byProject[slug]);
  const remember = useFilterStore((s) => s.remember);
  const fromUrl = parseFilters(new URLSearchParams(params.toString()));
  const filters: ProjectFilters = { ...DEFAULT_FILTERS, ...(stored ?? {}), ...fromUrl };
  const key = `${filters.timeframe}|${filters.engines.join(",")}|${filters.topics.join(",")}${filters.timeframe === "custom" ? `|${filters.from ?? ""}|${filters.to ?? ""}` : ""}`;

  useEffect(() => {
    if (!params.has("tf")) {
      const q = new URLSearchParams(params.toString());
      for (const [k, v] of filtersToQuery(filters)) q.set(k, v);
      router.replace(`${pathname}?${q}`, { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const set = useCallback(
    (patch: Partial<ProjectFilters>) => {
      const next = { ...filters, ...patch };
      remember(slug, next);
      const q = new URLSearchParams(params.toString());
      q.delete("engines");
      q.delete("topics");
      q.delete("from");
      q.delete("to");
      for (const [k, v] of filtersToQuery(next)) q.set(k, v);
      router.replace(`${pathname}?${q}`, { scroll: false });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, params, pathname, remember, router, slug],
  );
  return { filters, set, key };
}
