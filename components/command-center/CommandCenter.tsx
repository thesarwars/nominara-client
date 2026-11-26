"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { unwrap } from "@/lib/api/errors";
import { getWorkspaceSummary } from "@/lib/api/workspaces";
import { minPlanFor } from "@/lib/plans/snapshot";
import { personaDefaults } from "@/lib/persona";
import { qk, STALE } from "@/lib/query/keys";
import { useCan } from "@/lib/permissions/useCan";
import { useWalletSink, useWorkspaceDetail, useWorkspaceTimezone } from "@/lib/session";
import { useWorkspaceStore, type ProjectSort } from "@/lib/stores/useWorkspaceStore";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { ActionItems } from "./ActionItems";
import { useActionItems } from "./useActionItems";
import { HealthStrip } from "./HealthStrip";
import { useToolCatalog } from "./useToolCatalog";
import { MatrixToolbar, NewProjectTile, ProjectGrid, ProjectTable, sortRows, type MatrixControls } from "./ProjectMatrix";
import { scanRefetchInterval } from "./ScanStatus";
import { ToolsStrip } from "./ToolsStrip";

/**
 * Command Center — `/` (page-inventory §3, FR-DASH-01..08). The matrix, its engine options and the health
 * counts render from ONE GET /v1/workspaces/{id}/summary (owner decision 2026-10-23); sparklines come from
 * each row's denormalised sparkline_30d, never a per-project request.
 * Controls persist per user and mirror to the URL, which wins on load.
 */
export function CommandCenter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { me, ws, ents, wallet, zeroProjectTier, projectsMax, tier } = useShell();
  const sink = useWalletSink(ws);
  const catalog = useToolCatalog(ws);
  const store = useWorkspaceStore();

  const c: MatrixControls = {
    sort: (params.get("sort") as ProjectSort) || store.projectSort,
    engines: params.has("engines") ? (params.get("engines") || "").split(",").filter(Boolean) : store.dashboard.engines,
    timeframe: (params.get("tf") as MatrixControls["timeframe"]) || store.dashboard.timeframe,
    view: (params.get("view") as MatrixControls["view"]) || store.dashboard.view,
  };

  // Mirror the effective controls into the URL so reloading reproduces the exact view (FR-DASH-03).
  useEffect(() => {
    const q = new URLSearchParams({ sort: c.sort, tf: c.timeframe, view: c.view });
    if (c.engines.length) q.set("engines", c.engines.join(","));
    if (q.toString() !== params.toString()) router.replace(`${pathname}?${q}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.sort, c.timeframe, c.view, c.engines.join(",")]);

  const set = (p: Partial<MatrixControls>) => {
    if (p.sort) store.setProjectSort(p.sort);
    store.setDashboard({ ...(p.engines ? { engines: p.engines } : {}), ...(p.timeframe ? { timeframe: p.timeframe } : {}), ...(p.view ? { view: p.view } : {}) });
    const q = new URLSearchParams(params);
    if (p.sort) q.set("sort", p.sort);
    if (p.timeframe) q.set("tf", p.timeframe);
    if (p.view) q.set("view", p.view);
    if (p.engines && p.engines.length) q.set("engines", p.engines.join(","));
    else if (p.engines) q.delete("engines");
    router.replace(`${pathname}?${q}`, { scroll: false });
  };

  const summary = useQuery({
    queryKey: qk.summary(ws ?? ""),
    queryFn: async () => unwrap(await getWorkspaceSummary(ws!), sink),
    enabled: !!ws && !zeroProjectTier,
    staleTime: STALE.summary,
    placeholderData: (prev) => prev,
    // Bounded polling for the scan status line (STORY-175 AC5, decision 81a): fast while a card is scanning or processing, 60 s otherwise.
    // Covers runs started elsewhere and runs the stuck-run reaper finishes; neither reaches this screen as a realtime event. Never in a background tab.
    refetchInterval: (q) => scanRefetchInterval(q.state.data),
  });
  // tracking:trigger from the matrix; a manager is scoped, and the project list only returns projects in their scope.
  const canRun = useCan("tracking:trigger").allowed;
  const tz = useWorkspaceTimezone();
  const wsName = useWorkspaceDetail(ws).data?.detail.name;
  const items = useActionItems(ws, tier === "normal", sink);

  useEffect(() => {
    if (zeroProjectTier) router.replace("/tools"); // FR-DASH-07: /tools becomes the home route
  }, [router, zeroProjectTier]);

  const landing = personaDefaults(me.data?.persona).projectLandingTab;
  const rows = useMemo(() => sortRows(summary.data?.projects ?? [], c.sort), [summary.data, c.sort]);
  const atLimit = projectsMax !== null && rows.length >= projectsMax;
  const unlockPlan = minPlanFor("projects.max", (v) => typeof v === "number" && v > (projectsMax ?? 0));

  if (zeroProjectTier) return null;

  return (
    <div className="mx-auto w-full max-w-page space-y-6 px-6 py-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          {wsName && <p className="font-mono text-2xs tracking-widest text-muted uppercase">Workspace · {wsName}</p>}
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-fg">Command Center</h1>
        </div>
        {summary.data && (
          <p className="tnum text-ui text-muted">
            {rows.length} project{rows.length === 1 ? "" : "s"}
          </p>
        )}
      </header>

      {ents.data && wallet.data ? (
        <HealthStrip ents={ents.data} wallet={wallet.data} projectsUsed={summary.data?.health.projects_used ?? 0} promptsUsed={summary.data?.health.prompts_used ?? 0} />
      ) : (
        <Skeleton className="h-32 w-full" />
      )}

      <section aria-labelledby="ap-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="ap-h" className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
            Active projects
          </h2>
          <MatrixToolbar c={c} set={set} engineOptions={summary.data?.engines ?? []} />
        </div>
        {summary.isLoading ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-75" />
            ))}
          </div>
        ) : summary.isError ? (
          <div className="rounded-lg border border-line bg-surface">
            <ErrorState message={summary.error.message} onRetry={() => summary.refetch()} />
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface">
            <EmptyState
              title="Track your first brand"
              body="Add a project with just a URL — discovery, competitors and your first prompts follow on their own."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link href="/onboarding/project">
                    <Button variant="primary">
                      <Icon name="plus" size={15} /> New project
                    </Button>
                  </Link>
                  <Link href="/tools/visibility-scan">
                    <Button>Start from a Visibility Scan</Button>
                  </Link>
                </div>
              }
            />
          </div>
        ) : c.view === "grid" ? (
          <ProjectGrid tz={tz} canRun={canRun} engines={c.engines} rows={rows} hrefFor={(r) => `/p/${r.slug}/${landing}`} tile={<NewProjectTile atLimit={atLimit} used={rows.length} max={projectsMax} unlockPlan={unlockPlan} />} />
        ) : (
          <ProjectTable tz={tz} canRun={canRun} engines={c.engines} rows={rows} hrefFor={(r) => `/p/${r.slug}/${landing}`} />
        )}
      </section>

      <ActionItems items={items.items} loading={items.loading || tier === "unknown"} error={items.error} onRetry={items.retry} hasMore={items.hasMore} limit={6} />
      <ToolsStrip available={wallet.data?.available ?? null} ents={ents.data} catalog={catalog} />
    </div>
  );
}
