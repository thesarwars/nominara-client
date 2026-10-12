"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { RunEstimate } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { estimateRun, triggerDeepScan, undoRun } from "@/lib/api/tracking";
import { fmtCredits } from "@/lib/format";
import { RUN_COPY } from "@/lib/copy/metrics";
import { NOT_CAPTURABLE, scanBlockFromProblem, undoRefusalMessage, type ScanBlock } from "@/lib/run-outcomes";
import { qk } from "@/lib/query/keys";
import { useWalletSink } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import type { Shortfall } from "./CostModal";

const UNDO_MS = 5000;

/**
 * The manual deep scan flow (FR-OVW-07/08, FR-CST-01..04): free estimate → modal when the server
 * says any escalation threshold holds → confirm echoing the exact figure. Below every threshold it
 * runs at once with a 5-second undo. 409 re-presents the modal; 402 becomes a purchase step.
 * `capturable=false` and 422 `precondition_unmet` become a named block — never a purchase step.
 * An undo is read for its `refusal` code, not assumed to have worked.
 */
export function useDeepScan(ws: string | null, projectId: string | null, projectName: string) {
  const qc = useQueryClient();
  const sink = useWalletSink(ws);
  const push = useToasts((s) => s.push);
  const [open, setOpen] = useState(false);
  const [estimate, setEstimate] = useState<RunEstimate | null>(null);
  const [priceChanged, setPriceChanged] = useState<{ shown: number; recomputed: number } | null>(null);
  const [shortfall, setShortfall] = useState<Shortfall | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Keyed by project so a block never leaks onto another project's control.
  const [blockedFor, setBlockedFor] = useState<{ projectId: string; block: ScanBlock } | null>(null);
  const blocked = blockedFor && blockedFor.projectId === projectId ? blockedFor.block : null;
  const setBlocked = useCallback((block: ScanBlock | null) => setBlockedFor(block && projectId ? { projectId, block } : null), [projectId]);

  const undo = useCallback(
    async (runId: string) => {
      const r = await undoRun(runId);
      if (r.wallet) sink(r.wallet);
      if (!r.ok) return push({ title: "Scan could not be undone", body: RUN_COPY.undo_failed, tone: "critical" }, 8000);
      if (r.data.refusal) return push({ title: "Scan could not be undone", body: undoRefusalMessage(r.data.refusal), tone: "critical" }, 9000);
      if (ws) qc.setQueryData(qk.run(ws, runId), r.data.run);
      push({ title: "Scan undone", body: `${fmtCredits(r.data.credits_refunded)} released back to your wallet.` });
    },
    [push, qc, sink, ws],
  );

  const execute = useCallback(
    async (shown: number, est: RunEstimate | null) => {
      if (!projectId || !ws) return;
      setBusy(true);
      const r = await triggerDeepScan(projectId, shown);
      setBusy(false);
      if (r.wallet) sink(r.wallet);
      if (!r.ok) {
        if (r.error.code === "price_changed") {
          const fresh = await estimateRun(projectId);
          const recomputed = Number(r.error.details?.recomputed ?? (fresh.ok ? fresh.data.credits : shown));
          if (fresh.ok) setEstimate(fresh.data);
          setPriceChanged({ shown, recomputed });
          setOpen(true);
          return;
        }
        if (r.error.code === "insufficient_credits") {
          const d = r.error.details ?? {};
          setShortfall({ required: Number(d.required ?? shown), available: Number(d.available ?? 0), packs: (d.packs as Shortfall["packs"]) ?? [] });
          setOpen(true);
          return;
        }
        const block = scanBlockFromProblem(r.error);
        if (block) {
          setOpen(false);
          setBlocked(block);
          return;
        }
        setError(r.error.message);
        return;
      }
      setOpen(false);
      const run = r.data;
      qc.setQueryData(qk.run(ws, run.run_id), run);
      void qc.invalidateQueries({ queryKey: qk.summary(ws) }); // the Command Center card moves to "Scanning" without a reload
      const until = Date.now() + UNDO_MS;
      push(
        {
          title: `Deep scan started — ${projectName}`,
          body: `${fmtCredits(shown)} reserved. Every metric refreshes when it finishes.`,
          href: `?run=${run.run_id}`,
          action: est && !est.confirmation.required ? { label: "Undo", until, run: () => void undo(run.run_id) } : undefined,
        },
        est && !est.confirmation.required ? UNDO_MS + 1000 : 7000,
      );
    },
    [projectId, projectName, push, qc, setBlocked, sink, undo, ws],
  );

  const start = useCallback(async () => {
    if (!projectId) return;
    setError(null);
    setPriceChanged(null);
    setShortfall(null);
    setEstimate(null);
    setBlocked(null);
    const r = await estimateRun(projectId);
    if (!r.ok) {
      const block = scanBlockFromProblem(r.error);
      if (block) setBlocked(block);
      else setError(r.error.message);
      return;
    }
    const est = unwrap(r, sink);
    setEstimate(est);
    if (!est.capturable) {
      setBlocked(NOT_CAPTURABLE);
      return;
    }
    if (est.confirmation.required || est.wallet.shortfall) setOpen(true);
    else await execute(est.credits, est);
  }, [execute, projectId, setBlocked, sink]);

  return { open, setOpen, estimate, priceChanged, shortfall, busy, error, blocked, clearBlock: () => setBlocked(null), start, confirm: () => estimate && execute(estimate.credits, estimate) };
}
