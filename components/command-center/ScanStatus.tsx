"use client";

import Link from "next/link";
import type { ProjectSummaryRow, WorkspaceSummary } from "@/lib/api/contract";
import { fmtDateTime, fmtUtc } from "@/lib/format";

/** While any card is scanning or processing the summary is refetched at this interval (STORY-175 AC5). */
export const SCAN_POLL_MS = 15_000;
/**
 * With nothing in flight the summary is still refetched at this bounded interval (decision 81a): the Command Center joins no project
 * room, so the gateway never delivers it a run's frames and a run started elsewhere is only seen by reading. TanStack does not run
 * intervals in a background tab, so a hidden Command Center costs nothing.
 */
export const IDLE_POLL_MS = 60_000;

export type ScanKind = "none" | "scanning" | "processing" | "done" | "failed";

/** `last_scan` is optional on the contract; absent is the same as null. rolled_up is only read for completed/partial runs. */
export function scanKindOf(r: Pick<ProjectSummaryRow, "last_scan">): ScanKind {
  const s = r.last_scan;
  if (!s) return "none";
  if (s.status === "queued" || s.status === "running") return "scanning";
  if (s.status === "failed" || s.status === "canceled") return "failed";
  return s.rolled_up ? "done" : "processing";
}

export const scanRefetchInterval = (data: WorkspaceSummary | undefined): number | false =>
  data?.projects.some((p) => {
    const k = scanKindOf(p);
    return k === "scanning" || k === "processing";
  })
    ? SCAN_POLL_MS
    : IDLE_POLL_MS;

/** The sort key for `recency`: when the latest scan finished, else when it started; null means never scanned. */
export const scanRecency = (r: Pick<ProjectSummaryRow, "last_scan">): number | null => {
  const at = r.last_scan?.completed_at ?? r.last_scan?.started_at;
  return at ? Date.parse(at) : null;
};

/**
 * Exactly one status line per project (STORY-175 AC4). The state is always spelled out in text; the
 * dot is decoration (aria-hidden) and only pulses when motion is allowed (AC8). Run first scan and
 * Retry are links to the project, where the deep-scan control shows its price and confirms - the card
 * never debits credits itself.
 */
export function ScanStatusLine({ r, href, tz, canRun }: { r: ProjectSummaryRow; href: string; tz: string; canRun: boolean }) {
  const kind = scanKindOf(r);
  const s = r.last_scan;
  const action = (label: string) =>
    canRun ? (
      <Link href={href} className="font-medium text-primary-ink hover:underline">
        {label}
      </Link>
    ) : null;
  const dot = <span data-scan-dot aria-hidden="true" className="inline-block size-1.5 rounded-full bg-primary motion-safe:animate-pulse" />;
  return (
    <span data-scan-status={kind} className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs/inherit text-fg-2">
      {kind === "none" && (
        <>
          <span>Not scanned yet</span>
          {action("Run first scan")}
        </>
      )}
      {kind === "scanning" && (
        <span className="inline-flex items-center gap-1.5">
          {dot}
          <span role="status">
            Scanning · {s!.captured_cells} of {s!.planned_cells} answers
          </span>
        </span>
      )}
      {kind === "processing" && (
        <span className="inline-flex items-center gap-1.5">
          {dot}
          <span role="status">Processing results</span>
        </span>
      )}
      {kind === "done" && (
        <span title={fmtUtc(s!.completed_at ?? s!.started_at)}>Last scan {fmtDateTime(s!.completed_at ?? s!.started_at, tz)}</span>
      )}
      {kind === "failed" && (
        <>
          <span>Last scan failed</span>
          {action("Retry")}
        </>
      )}
    </span>
  );
}
