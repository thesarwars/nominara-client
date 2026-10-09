import type { PortalFooter } from "@/lib/api/contract";
import { engineLabel } from "@/lib/engines";
import { fmtInt, fmtPct } from "@/lib/format";
import { Skeleton } from "@/components/ui/States";

const SOURCE_WORD = { live: "live", demo: "demo", mixed: "mixed" } as const;

/**
 * The methodology that travels with every number (NFR-AGY-05): data-through date, timeframe, sample size,
 * live-capture ratio, scoring version, and each engine's data source in the one vocabulary
 * (live | demo | mixed | no data). The ONLY place this text is written — the portal and the report
 * preview both render it, so neither can drop or re-word it.
 *
 *   footer undefined  still loading   -> skeleton (holds the layout)
 *   footer null       not available   -> says so, out loud; a number never travels without its methodology
 *
 * Absence is not zero: a null date or ratio is "—", never a date, "0%" or "n/a".
 */
export function MethodologyFooterView({ footer, tz: _tz }: { footer: PortalFooter | null | undefined; tz: string }) {
  return (
    <div role="contentinfo" aria-label="Methodology">
      {footer === undefined ? (
        <Skeleton className="h-8 w-full" />
      ) : footer === null ? (
        <p>Methodology is unavailable right now. Do not rely on or share these figures until it loads.</p>
      ) : (
        <>
          <p className="tnum">
            Data through {footer.data_through ?? "—"} · {footer.timeframe} · {footer.sample_size === undefined ? "" : `${fmtInt(footer.sample_size)} answers · `}live-capture ratio {footer.live_capture_ratio === null ? "—" : fmtPct(footer.live_capture_ratio)} · scoring {footer.scoring_version}
            {footer.weight_overrides ? " · custom weights" : ""}
          </p>
          <p>
            Engines:{" "}
            {footer.engines
              .map((key) => {
                const src = footer.engine_data_sources.find((s) => s.engine_key === key)?.data_source ?? null;
                return `${engineLabel(key)} (${src === null ? "no data" : SOURCE_WORD[src]})`;
              })
              .join(", ")}
          </p>
          <p>{footer.note}</p>
        </>
      )}
    </div>
  );
}
