"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { getGeoDigest, getGrowthMap, getScorecards } from "@/lib/api/analytics";
import { GROWTH_MAP_TIMEFRAMES, type GrowthMapTimeframe } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { getRenderingQuality } from "@/lib/api/projects";
import { engineLabel } from "@/lib/engines";
import { minPlanFor } from "@/lib/plans/snapshot";
import { analyticsQuery } from "@/lib/query/analytics-query";
import { qk, STALE } from "@/lib/query/keys";
import { ent, entNumber, useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { BenchmarkPanel } from "./BenchmarkPanel";
import { FirstResults, GuidedTour } from "./FirstResults";
import { GrowthMapPanel } from "./GrowthMapPanel";
import { MetricCards } from "./MetricCards";
import { RunStatus } from "./RunStatus";
import { SchedulePanel } from "./SchedulePanel";
import { TopLevers } from "./TopLevers";
import { VisibilityPanel } from "./VisibilityPanel";

/**
 * Overview — /p/{project}/overview (page-inventory §5, FR-OVW-01..08): "Where do I stand, and what
 * are my top three levers?" Every widget reads the project filters; one filter change refetches
 * each payload once.
 */
export function Overview() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const { slug, project, ws, ents, wallet } = useProject();
  const { filters, key } = useProjectFilters(slug);
  const sink = useWalletSink(ws);
  const [tour, setTour] = useState(false);
  const pid = project?.id ?? "";
  const customRange = filters.timeframe === "custom" && !!filters.from && !!filters.to;
  const q = analyticsQuery(filters);
  const enabled = !!ws && !!project;
  const tz = useWorkspaceTimezone();

  // STORY-066 — the Growth Map serves six timeframes (24h … 365d) while the shared filter, which every other widget's
  // 7d/30d/90d endpoint reads, does not; the panel keeps its own pick, which follows the shared filter until the user
  // picks another and resets when the shared filter changes.
  const [gmPick, setGmPick] = useState<{ base: string; tf: GrowthMapTimeframe } | null>(null);
  const shared = (GROWTH_MAP_TIMEFRAMES as readonly string[]).includes(filters.timeframe) ? (filters.timeframe as GrowthMapTimeframe) : "90d";
  // A custom range is the Growth Map's window too (never the "90d" fallback, which would draw a different window under the same filter); its own pick still wins.
  const gmTimeframe: GrowthMapTimeframe | "custom" = gmPick !== null && gmPick.base === filters.timeframe ? gmPick.tf : customRange ? "custom" : shared;
  const gq = gmTimeframe === "custom" ? { timeframe: "custom", engines: q.engines, ...(q.topics ? { topics: q.topics } : {}), from: filters.from, to: filters.to } : { timeframe: gmTimeframe, engines: q.engines, ...(q.topics ? { topics: q.topics } : {}) };

  const sc = useQuery({ queryKey: qk.scorecards(ws ?? "", pid, q), queryFn: async () => unwrap(await getScorecards(pid, q), sink), enabled, staleTime: STALE.scorecards, placeholderData: (p) => p });
  const gm = useQuery({
    queryKey: qk.growthMap(ws ?? "", pid, gq),
    queryFn: async () => {
      const r = await getGrowthMap(pid, gq);
      // STORY-066 AC13: the instant the payload arrived; the chart marks "nm:growth-map:rendered" once drawn.
      performance.mark("nm:growth-map:payload");
      return { data: unwrap(r, sink), version: r.ok ? (r.meta?.scoring_version ?? "v1") : "v1" };
    },
    enabled,
    staleTime: STALE.growthMap,
    placeholderData: (p) => p,
  });
  const geo = useQuery({ queryKey: qk.geo(ws ?? "", pid), queryFn: async () => unwrap(await getGeoDigest(pid), sink), enabled });
  const rendering = useQuery({ queryKey: qk.rendering(ws ?? "", pid), queryFn: async () => unwrap(await getRenderingQuality(pid), sink), enabled });

  const firstResults = search.get("onboarding") === "first-results";
  const runId = search.get("run");
  const dropParam = (name: string) => {
    const next = new URLSearchParams(search.toString());
    next.delete(name);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;
  const base = `/p/${project.slug}`;
  const csv = ent(ents.data, "exports.csv") === true;
  const tracked = gm.data ? gm.data.data.series.filter((s) => s.entity_type !== "derived").length : null;
  const brand = gm.data?.data.series.find((s) => s.entity_type === "brand");
  const ratios = brand?.points.map((p) => p.live_ratio).filter((x): x is number => x !== null) ?? [];

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6" data-filters={key}>
      {runId && <RunStatus ws={ws} runId={runId} onClose={() => dropParam("run")} />}
      {firstResults && sc.data && (
        <FirstResults
          ws={ws}
          projectId={project.id}
          engineCount={sc.data.engines.length}
          freeAllowance={search.get("free") === "discovery" ? (entNumber(ents.data, "prompts.free_at_creation") ?? 0) : 0}
          onDone={() => {
            dropParam("onboarding");
            dropParam("free");
            setTour(true);
          }}
        />
      )}

      {sc.isLoading ? (
        <Skeleton className="h-70 w-full" />
      ) : sc.isError ? (
        <div className="rounded-lg border border-line bg-surface">
          <ErrorState message={sc.error.message} onRetry={() => sc.refetch()} />
        </div>
      ) : sc.data ? (
        <>
          <VisibilityPanel sc={sc.data} timeZone={tz} promptsHref={`${base}/prompts`} />
          <MetricCards sc={sc.data} trackedEntities={tracked} rendering={rendering.data} base={base} />
        </>
      ) : null}

      <TopLevers digest={geo.data} loading={geo.isLoading} error={geo.isError ? geo.error.message : null} onRetry={() => geo.refetch()} base={base} />

      <GrowthMapPanel
        gm={gm.data?.data}
        loading={gm.isLoading}
        error={gm.isError ? gm.error.message : null}
        onRetry={() => gm.refetch()}
        timeZone={tz}
        canExport={csv}
        exportPlan={minPlanFor("exports.csv", (v) => v === true)}
        fileName={`${project.slug}-growth-map-${gmTimeframe}.csv`}
        timeframe={gmTimeframe}
        onTimeframe={(tf) => setGmPick({ base: filters.timeframe, tf })}
        footer={
          gm.data && sc.data
            ? {
                dataThrough: gm.data.data.timeframe.to,
                engines: sc.data.engines.map((e) => engineLabel(e.engine_key, e.display_name)).join("; "),
                timeframe: `${gm.data.data.timeframe.from} to ${gm.data.data.timeframe.to} (${gmTimeframe}, by ${gm.data.data.granularity})`,
                // The exported window's own answers: the Growth Map's timeframe may differ from the scorecards'.
                sampleSize: (gm.data.data.series.find((s) => s.entity_type === "brand")?.points ?? []).reduce((a, p) => a + p.cells, 0),
                liveRatio: ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : null,
                scoringVersion: gm.data.version,
              }
            : null
        }
      />

      {/* After the scorecards, like the schedule below: a screen whose own scorecards failed has one Retry, not two, and the panel lands below the fold without shifting what is above it. */}
      {sc.data && <BenchmarkPanel ws={ws} projectId={project.id} />}

      {sc.data && (
        <SchedulePanel
          ws={ws}
          project={{ id: project.id, name: project.name, prompts_active: project.prompts_active }}
          sc={sc.data}
          price={entNumber(ents.data, "deep_scan.credits")}
          available={wallet.data?.available ?? null}
          prioritySubset={entNumber(ents.data, "scan.priority_subset_size")}
          timeZone={tz}
        />
      )}
      {tour && <GuidedTour onClose={() => setTour(false)} />}
    </div>
  );
}
