import { DAILY_CAP_COPY } from "@/lib/copy/metrics";
import { fmtDateTime, fmtInt, fmtUtc } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";
import type { BillingUsage } from "@/lib/api/contract";

type Counter = { used: number; cap: number | null } | undefined;

/** One meter: the figure in words ("2 of 3"), a bar, and a full-state glyph + label, so status is never colour-only (NFR-UI-02). */
function Meter({ label, c }: { label: string; c: { used: number; cap: number } }) {
  const full = c.used >= c.cap;
  const pct = c.cap > 0 ? Math.min(100, Math.round((c.used / c.cap) * 100)) : 100;
  return (
    <div className="min-w-48 flex-1">
      <div className="flex items-baseline justify-between gap-2 text-ui">
        <span className="text-fg-2">{label}</span>
        <span className="tnum font-medium text-fg">
          {fmtInt(c.used)} of {fmtInt(c.cap)}
        </span>
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={c.cap} aria-valuenow={Math.min(c.used, c.cap)} aria-valuetext={`${c.used} of ${c.cap} used`} className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div className={full ? "h-full bg-critical" : "h-full bg-primary"} style={{ width: `${pct}%` }} />
      </div>
      {full && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs/inherit font-medium text-critical">
          <Icon name="alert" size={12} /> Limit reached
        </p>
      )}
    </div>
  );
}

/**
 * STORY-096 AC15: the daily caps from GET /billing/usage. A counter whose `cap` is null has no cap on this plan and is not shown at all;
 * when neither has one the whole block is absent. An absent counter (an older API) is absent, never rendered as 0 of anything.
 */
export function DailyCaps({ usage, timeZone }: { usage: Pick<BillingUsage, "daily_lookups" | "daily_nlp_parses" | "daily_resets_at">; timeZone: string }) {
  const rows: Array<[string, Counter]> = [
    [DAILY_CAP_COPY.lookups, usage.daily_lookups],
    [DAILY_CAP_COPY.nlpParses, usage.daily_nlp_parses],
  ];
  const shown = rows.filter((r): r is [string, { used: number; cap: number }] => !!r[1] && r[1].cap !== null);
  if (shown.length === 0) return null;
  return (
    <div className="mt-4 border-t border-line pt-3" data-testid="daily-caps">
      <p className="text-xs/inherit font-medium text-muted">{DAILY_CAP_COPY.title}</p>
      <div className="mt-2 flex flex-wrap gap-x-8 gap-y-3">
        {shown.map(([label, c]) => (
          <Meter key={label} label={label} c={c} />
        ))}
      </div>
      <p className="mt-2 text-xs/inherit text-muted">
        {usage.daily_resets_at && (
          <>
            {DAILY_CAP_COPY.resets} <span title={fmtUtc(usage.daily_resets_at)}>{fmtDateTime(usage.daily_resets_at, timeZone)}</span>. {" "}
          </>
        )}
        {DAILY_CAP_COPY.notLifted}
      </p>
    </div>
  );
}
