"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getRetentionExport, requestRetentionExport } from "@/lib/api/settings";
import type { RetentionExport } from "@/lib/api/contract";
import { RETENTION_EXPORT_COPY as COPY } from "@/lib/copy/metrics";
import { fmtDateTime, fmtInt, fmtUtc } from "@/lib/format";
import { useCan } from "@/lib/permissions/useCan";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { ErrorState, PartialBanner, Skeleton } from "@/components/ui/States";
import { StepUpDialog } from "./StepUpDialog";
import { openRetentionExportDownload } from "./retentionExportDownload";

/** How often the status is re-read while the export builds. No realtime event carries it, so a slow, bounded read; it stops at any other status. */
const BUILDING_POLL_MS = 10_000;

const stepUpMethods = (e: { details?: Record<string, unknown> }) => {
  const m = (e.details as { methods?: string[] } | undefined)?.methods;
  return m?.length ? m : ["email_otp"];
};

/** Status is a glyph plus a word, never colour alone (NFR-UI-02). */
function Status({ status }: { status: RetentionExport["status"] }) {
  const tone = status === "ready" ? "text-positive" : status === "failed" ? "text-critical" : status === "superseded" || status === "expired" ? "text-warn" : "text-info";
  const icon = status === "ready" ? "check" : status === "failed" || status === "superseded" ? "alert" : status === "expired" ? "clock" : "refresh";
  return (
    <span data-export-status={status} className={`inline-flex items-center gap-1 rounded-sm border border-line px-1.5 text-xs/inherit font-medium ${tone}`}>
      <Icon name={icon} size={12} /> {COPY.status[status]}
    </span>
  );
}

function Coverage({ x }: { x: RetentionExport }) {
  const projects = x.coverage?.projects ?? [];
  if (projects.length === 0) return null;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line text-ui" aria-label="What this export covers">
      {projects.map((p) => (
        <li key={p.project_id} className="flex flex-wrap items-baseline gap-x-4 px-3 py-1.5">
          <span className="font-medium text-fg">{p.name}</span>
          <span className="tnum text-fg-2">{p.raw_answers ? `${fmtInt(p.raw_answers.count)} ${COPY.coverage.raw}` : null}</span>
          <span className="tnum text-fg-2">{p.rollups ? `${fmtInt(p.rollups.count)} ${COPY.coverage.rollups}` : null}</span>
          <span className="tnum text-fg-2">{p.attribution ? `${fmtInt(p.attribution.count)} ${COPY.coverage.attribution}` : null}</span>
          {p.raw_answers && p.raw_answers.unreadable > 0 && <span className="text-warn">{COPY.coverage.unreadable(p.raw_answers.unreadable)}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * STORY-185: request the full export before a retention purge, watch it build, download it. Free (0 credits), stated on the control.
 * The request needs a fresh step-up: the dialog, then the same call once. A superseded, expired or failed export offers a new request;
 * a superseded export is never offered for download, because it no longer covers what will be purged.
 */
export function RetentionExportPanel({ ws, tz }: { ws: string; tz: string }) {
  const qc = useQueryClient();
  const { me } = useShell();
  const canWrite = useCan("billing:write");
  const [note, setNote] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState<string[] | null>(null);
  const q = useQuery({
    queryKey: qk.retentionExport(ws),
    queryFn: async () => unwrap(await getRetentionExport()),
    refetchInterval: (query) => {
      const s = query.state.data?.export?.status;
      return s === "requested" || s === "building" ? BUILDING_POLL_MS : false;
    },
  });
  const request = useMutation({
    mutationFn: async (_v: { retried?: boolean }) => unwrap(await requestRetentionExport()),
    onSuccess: (x) => {
      setNote(null);
      qc.setQueryData(qk.retentionExport(ws), (old: typeof q.data) => ({ available: true, purge_not_before: old?.purge_not_before ?? x.coverage?.purge_not_before ?? null, export: x }));
    },
    onError: (e: Error, v) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") {
        if (!v.retried) return setStepUp(stepUpMethods(e.problem));
        return setNote(COPY.stepUpFailed);
      }
      if (e instanceof ApiError && e.problem.code === "precondition_unmet") {
        setNote(COPY.notAvailableNow);
        return void qc.invalidateQueries({ queryKey: qk.retentionExport(ws) });
      }
      setNote(COPY.requestFailed);
    },
  });

  if (q.isPending) return <Skeleton className="h-28 w-full" />;
  if (q.isError) return <ErrorState message="We couldn’t load the export." onRetry={() => void q.refetch()} />;
  const { available, export: x } = q.data;
  if (!available) return <p className="text-ui text-muted">{COPY.unavailable}</p>;

  const canRequestNew = !x || x.status === "failed" || x.status === "expired" || x.status === "superseded";
  const reasonKey = "export-perm-reason";
  return (
    <div className="space-y-3 rounded-md border border-line p-3" data-testid="retention-export">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-ui font-semibold text-fg">{COPY.title}</h4>
        {x && <Status status={x.status} />}
      </div>
      {!x && <p className="text-ui text-fg-2">{COPY.intro}</p>}
      {x && (x.status === "requested" || x.status === "building") && <p role="status" className="text-ui text-fg-2">{COPY.preparing}</p>}
      {x?.status === "ready" && (
        <>
          <p className="text-ui text-fg-2" title={fmtUtc(x.expires_at)}>
            {COPY.ready(fmtDateTime(x.expires_at, tz))}
          </p>
          {x.coverage && !x.coverage.complete && <PartialBanner>{COPY.incomplete}</PartialBanner>}
          <Coverage x={x} />
          <Button variant="primary" size="sm" onClick={() => openRetentionExportDownload(x.id)}>
            <Icon name="download" size={13} /> {COPY.download}
          </Button>
        </>
      )}
      {x?.status === "failed" && (
        <p role="alert" className="text-ui text-critical">
          {x.error_code === "zip_limit" ? COPY.failed.zip_limit : x.error_code === "deferral_ended" ? COPY.failed.deferral_ended : COPY.failed.other}
        </p>
      )}
      {x?.status === "expired" && <p className="text-ui text-fg-2" title={fmtUtc(x.expires_at)}>{COPY.expired(fmtDateTime(x.expires_at, tz))}</p>}
      {x?.status === "superseded" && <p role="status" className="text-ui text-warn">{COPY.superseded}</p>}
      {canRequestNew && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="sm" disabled={!canWrite.allowed || request.isPending} aria-describedby={reasonId(canWrite, reasonKey)} onClick={() => { setNote(null); request.mutate({}); }}>
            {x ? COPY.requestAgain : COPY.request} · {COPY.free}
          </Button>
          <PermissionReason id={reasonKey} can={canWrite} />
        </div>
      )}
      {note && <p role="alert" className="text-xs/inherit text-critical">{note}</p>}
      <StepUpDialog
        open={!!stepUp}
        methods={stepUp ?? []}
        ws={ws}
        email={me.data?.user.email}
        onVerified={() => {
          setStepUp(null);
          request.mutate({ retried: true });
        }}
        onCancel={() => setStepUp(null)}
      />
    </div>
  );
}
