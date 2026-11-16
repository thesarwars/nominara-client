"use client";

import type { RunEstimate } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { fmtCredits, fmtInt } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { CostButton } from "./CostButton";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { ShortfallPanel, type Shortfall } from "./ShortfallPanel";

export type { Shortfall };

/**
 * The cost confirmation modal (page-inventory §3, FR-CST-01..04). Scope, the EXACT flat price,
 * the wallet before and after, scans left this cycle, and the reminder that scheduled scans are
 * free. No estimate, no range. Every figure comes from the server's estimate.
 */
export function CostModal({
  open,
  onOpenChange,
  title,
  estimate,
  engineCount,
  priceChanged,
  shortfall,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  estimate: RunEstimate | null;
  engineCount: number;
  priceChanged: { shown: number; recomputed: number } | null;
  shortfall: Shortfall | null;
  busy: boolean;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Confirm" description={title}>
      {!estimate ? (
        <p className="text-ui text-muted">Getting the exact price…</p>
      ) : shortfall ? (
        <ShortfallPanel shortfall={shortfall} onClose={() => onOpenChange(false)} />
      ) : (
        <div className="space-y-3 text-ui">
          {priceChanged && (
            <p role="alert" className="rounded-md bg-warn-bg px-3 py-2 text-warn">
              The price changed from {fmtCredits(priceChanged.shown)} to {fmtCredits(priceChanged.recomputed)}. Review it before confirming.
            </p>
          )}
          <dl className="grid grid-cols-[72px_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">Scope</dt>
            <dd className="text-fg-2">
              Every tracked prompt on every engine — {fmtInt(estimate.prompt_count)} × {engineCount} = {fmtInt(estimate.forecast.planned_cells)} answers, plus the AUX audit. The same scope as your
              scheduled full-set run.
            </dd>
            <dt className="text-muted">Price</dt>
            <dd className="tnum font-medium text-fg">{fmtCredits(estimate.credits)} — flat. No per-prompt or per-engine arithmetic.</dd>
            <dt className="text-muted">Wallet</dt>
            <dd className="tnum text-fg-2">
              {fmtInt(estimate.wallet.available)} available <Icon name="arrowRight" size={12} className="mx-0.5 inline align-[-1px]" /> {fmtInt(estimate.wallet.after)} after · {fmtInt(estimate.scans_affordable)} more scans this cycle
            </dd>
          </dl>
          <p className="flex gap-2 rounded-md bg-surface-2 px-3 py-2 text-fg-2">
            <Icon name="info" size={14} className="mt-0.5 shrink-0" />
            {METRIC_COPY.scheduled_runs_free}
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <CostButton variant="primary" credits={estimate.credits} separator=" — " disabled={busy} onClick={onConfirm}>
              Confirm
            </CostButton>
          </div>
        </div>
      )}
    </Modal>
  );
}
