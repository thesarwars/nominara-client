"use client";

import Link from "next/link";
import type { Scorecards } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { engineLabel } from "@/lib/engines";
import { fmtCredits, fmtDateTime, fmtInt, fmtUtc } from "@/lib/format";
import { useCan } from "@/lib/permissions/useCan";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { CostModal } from "@/components/cost/CostModal";
import { useDeepScan } from "@/components/cost/useDeepScan";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/** The deep scans of the billing cycle: `limit` null = no limit, `remaining` null = no limit. A contract field still pending; declared here so the panel is built for it. */
export interface DeepScanQuota {
  limit: number | null;
  used: number;
  remaining: number | null;
  resets_at: string;
}

/**
 * Schedule and the manual deep scan (FR-OVW-07/08): the next scheduled runs marked "included,
 * 0 credits", and ONE "Run deep scan now" control carrying the flat price in its label. Short of
 * credits it is disabled with the exact shortfall and a top-up link. There is no partial scan.
 */
export function SchedulePanel({
  ws,
  project,
  sc,
  price,
  available,
  prioritySubset,
  quota,
  timeZone,
}: {
  ws: string;
  project: { id: string; name: string; prompts_active: number };
  sc: Scorecards;
  price: number | null;
  available: number | null;
  prioritySubset: number | null;
  /**
   * The deep scans left this cycle (STORY-090 AC19). PENDING in the contract (lib/api/availability `pendingContract.deepScanQuota`), so Overview passes none today;
   * `limit: null` is an unlimited plan, never zero. Wallet divided by price is not a quota and is only stated when no quota is served.
   */
  quota?: DeepScanQuota | null;
  timeZone: string;
}) {
  const scan = useDeepScan(ws, project.id, project.name);
  // POST /v1/runs/estimate and POST /v1/runs both require tracking:trigger; a manager only for projects in scope.
  const trigger = useCan("tracking:trigger", { projectId: project.id });
  const groups = new Map<string, string[]>();
  for (const e of sc.engines) if (e.next_run_at) groups.set(e.next_run_at, [...(groups.get(e.next_run_at) ?? []), e.engine_key]);
  const ordered = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const daily = (keys: string[]) => keys.every((k) => (sc.engines.find((e) => e.engine_key === k)?.cadence_runs_per_cycle ?? 0) >= 28);
  const short = price !== null && available !== null && available < price ? price - available : 0;
  const affordable: number | null = price && available !== null ? Math.floor(available / price) : null;

  return (
    <section id="scan-schedule" aria-labelledby="sch-h" className="rounded-lg border border-line bg-surface p-4">
      <h2 id="sch-h" className="sr-only">
        Scan schedule
      </h2>
      <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[110px_1fr]">
        {ordered.length === 0 ? (
          <>
            <dt className="text-muted">Scheduled</dt>
            <dd className="text-fg-2">No scheduled scans on this plan.</dd>
          </>
        ) : (
          ordered.map(([at, keys], i) => {
            const prompts = daily(keys) && prioritySubset ? Math.min(prioritySubset, project.prompts_active) : project.prompts_active;
            return (
              <div key={at} className="contents">
                <dt className="text-muted">{i === 0 ? "Next auto" : "Then"}</dt>
                <dd className="tnum text-fg-2" title={fmtUtc(at)}>
                  {fmtDateTime(at, timeZone)} · {fmtInt(prompts)} {daily(keys) && prioritySubset ? "priority " : ""}prompts × {keys.length} engine{keys.length === 1 ? "" : "s"} ({keys.map((k) => engineLabel(k)).join(", ")}) ·{" "}
                  <span className="font-medium text-ok">included, 0 credits</span>
                </dd>
              </div>
            );
          })
        )}
      </dl>
      {price !== null && (
        <div className="mt-4 flex flex-wrap items-start gap-4 border-t border-line pt-4">
          <p className="max-w-xl flex-1 text-ui text-fg-2">
            <span className="font-medium text-fg">Need it now?</span> {METRIC_COPY.deep_scan_scope}
          </p>
          <div className="flex flex-col items-start gap-1">
            <Button variant="primary" onClick={scan.start} disabled={!trigger.allowed || short > 0 || scan.busy || scan.blocked?.kind === "not_capturable"} aria-describedby={reasonId(trigger, "scan-perm-reason")}>
              <Icon name="play" size={13} /> Run deep scan now — {fmtCredits(price)}
            </Button>
            <PermissionReason id="scan-perm-reason" can={trigger} />
            {short > 0 ? (
              <span className="text-xs/inherit text-critical">
                Short by {fmtCredits(short)} ·{" "}
                <Link href="/settings/billing" className="inline-flex items-center gap-0.5 font-medium underline">
                  Top up <Icon name="arrowRight" size={12} />
                </Link>
                <span className="block text-muted">{METRIC_COPY.scheduled_tracking_continues}</span>
              </span>
            ) : (
              <span className="tnum text-xs/inherit text-muted">
                {available === null ? "—" : fmtInt(available)} available
                {quota ? (
                  <>
                    {" · "}
                    {quota.limit === null ? "No limit on deep scans this cycle" : `${quota.remaining === null ? "—" : fmtInt(quota.remaining)} of ${fmtInt(quota.limit)} deep scans left this cycle`}
                    <span title={fmtUtc(quota.resets_at)}> · resets {fmtDateTime(quota.resets_at, timeZone).split(",")[0]}</span>
                  </>
                ) : (
                  affordable !== null && <> · {fmtInt(affordable)} more this cycle</>
                )}
              </span>
            )}
            {scan.blocked && (
              <span role={scan.blocked.kind === "not_capturable" ? "status" : "alert"} className="max-w-sm text-xs/inherit text-warn">
                {scan.blocked.message}
                {scan.blocked.kind === "not_capturable" && (
                  <button type="button" onClick={scan.clearBlock} className="ml-1 font-medium underline">
                    Check again
                  </button>
                )}
              </span>
            )}
            {scan.error && <span className="text-xs/inherit text-critical">{scan.error}</span>}
          </div>
        </div>
      )}
      <CostModal
        open={scan.open}
        onOpenChange={scan.setOpen}
        title={`Deep scan — ${project.name}`}
        estimate={scan.estimate}
        engineCount={scan.estimate?.engine_keys.length ?? sc.engines.length}
        priceChanged={scan.priceChanged}
        shortfall={scan.shortfall}
        busy={scan.busy}
        onConfirm={() => void scan.confirm()}
      />
    </section>
  );
}
