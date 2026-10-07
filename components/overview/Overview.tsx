"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { getGeoDigest, getGrowthMap, getScorecards } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/errors";
import { getRenderingAttributes } from "@/lib/api/projects";
import { engineLabel } from "@/lib/engines";
import { minPlanFor } from "@/lib/plans/snapshot";
import { qk, STALE } from "@/lib/query/keys";
import { ent, entNumber, useWalletSink } from "@/lib/session";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { ErrorState, Skeleton } from "@/components/ui/States";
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
  const { slug, project, ws, ents, wallet, me } = useProject();
  const { filters, key } = useProjectFilters(slug);
  const sink = useWalletSink(ws);
  const [tour, setTour] = useState(false);
  const pid = project?.id ?? "";
  const q = { timeframe: filters.timeframe, engines: filters.engines.join(","), topics: filters.topics.join(",") };
  const enabled = !!ws && !!project;
  const tz = me.data?.timezone ?? "UTC";

  const sc = useQuery({ queryKey: qk.scorecards(ws ?? "", pid, q), queryFn: async () => unwrap(await getScorecards(pid, q), sink), enabled, staleTime: STALE.scorecards, placeholderData: (p) => p });
  const gm = useQuery({
    queryKey: qk.growthMap(ws ?? "", pid, q),
    queryFn: async () => {
      const r = await getGrowthMap(pid, q);
      return { data: unwrap(r, sink), version: r.ok ? (r.meta?.scoring_version ?? "v1") : "v1" };
    },
    enabled,
    staleTime: STALE.growthMap,
    placeholderData: (p) => p,
  });
  const geo = useQuery({ queryKey: qk.geo(ws ?? "", pid), queryFn: async () => unwrap(await getGeoDigest(pid), sink), enabled });
  const rendering = useQuery({ queryKey: qk.rendering(ws ?? "", pid), queryFn: async () => unwrap(await getRenderingAttributes(pid), sink), enabled });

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
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-6 py-6" data-filters={key}>
      {runId && <RunStatus ws={ws} runId={runId} onClose={() => dropParam("run")} />}
      {firstResults && sc.data && (
        <FirstResults
          ws={ws}
          projectId={project.id}
          engineCount={sc.data.engines.length}
          onDone={() => {
            dropParam("onboarding");
            setTour(true);
          }}
        />
      )}

      {sc.isLoading ? (
        <Skeleton className="h-[280px] w-full" />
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
        fileName={`${project.slug}-growth-map-${filters.timeframe}.csv`}
        footer={
          gm.data && sc.data
            ? {
                dataThrough: gm.data.data.timeframe.to,
                engines: sc.data.engines.map((e) => engineLabel(e.engine_key, e.display_name)).join("; "),
                timeframe: `${gm.data.data.timeframe.from} to ${gm.data.data.timeframe.to} (${filters.timeframe})`,
                sampleSize: sc.data.blended.measured_cells,
                liveRatio: ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : null,
                scoringVersion: gm.data.version,
              }
            : null
        }
      />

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
