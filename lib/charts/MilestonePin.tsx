"use client";

import type { GrowthMapGranularity, Milestone } from "@/lib/api/contract";
import { fmtDate, fmtDateTime, fmtScore, fmtSigned } from "@/lib/format";
import { milestoneMark } from "./growth-map-marks";

/**
 * One Growth Map pin and its popover. A work pin is a filled dot in its severity colour; a CONFIGURATION pin
 * (STORY-066 AC9) is a smaller hollow diamond in the muted ink — present and openable, but visibly not an
 * achievement. Every impact shown carries its caveat (NFR-ANL-05).
 */
export function MilestonePin({
  m,
  left,
  timeZone,
  granularity = "day",
  open,
  onToggle,
}: {
  m: Milestone;
  left: number;
  timeZone: string;
  /** The chart's granularity: on the 24h (hourly) chart a pin says the hour it happened, not only its date. */
  granularity?: GrowthMapGranularity;
  open: boolean;
  onToggle: () => void;
}) {
  const mark = milestoneMark(m);
  const shape =
    mark.emphasis === "low"
      ? "mt-0.5 size-3 rotate-45 rounded-[2px] border-[1.5px] border-muted bg-surface opacity-80"
      : `size-4 rounded-full border-2 border-surface ${m.severity === "positive" ? "bg-positive" : m.severity === "warning" ? "bg-warn" : "bg-info"}`;
  return (
    <div className="absolute top-1" style={{ left: left - 8 }}>
      <button type="button" aria-label={mark.label} data-emphasis={mark.emphasis} data-kind={m.kind} onClick={onToggle} className={`grid place-items-center ${shape}`} />
      {open && (
        <div role="dialog" className="absolute top-6 left-1/2 z-10 w-72 -translate-x-1/2 rounded-lg border border-line bg-surface p-3 text-[12px] shadow-pop">
          {mark.emphasis === "low" && <p className="text-[11px] font-medium tracking-wide text-muted uppercase">Configuration change</p>}
          <p className="font-semibold text-fg">{m.title}</p>
          <p className="text-muted">
            {(granularity === "hour" ? fmtDateTime : fmtDate)(m.occurred_at, timeZone)}
            {m.detail ? ` · ${m.detail}` : ""}
          </p>
          {m.measured_impact ? (
            <>
              <p className="tnum mt-2 text-fg-2">
                {fmtScore(m.measured_impact.visibility_before)} → {fmtScore(m.measured_impact.visibility_after_14d)} ({fmtSigned(m.measured_impact.delta)} over {m.measured_impact.window_days}d,{" "}
                {m.measured_impact.confidence} confidence)
              </p>
              <p className="mt-1 text-muted italic">{m.measured_impact.caveat}</p>
            </>
          ) : (
            <p className="mt-2 text-muted">No measured impact for this event.</p>
          )}
        </div>
      )}
    </div>
  );
}
