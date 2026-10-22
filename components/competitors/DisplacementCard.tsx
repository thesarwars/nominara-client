"use client";

import Link from "next/link";
import type { Displacement } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtPct } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

const CLASS: Record<string, string> = { recommendation: "recommendation clause", ranked: "ranked", neutral_list: "neutral list", also_consider: "also consider", caveat: "caveat" };

function pos(rank: number | null, positionClass: string | null) {
  return rank === null ? "absent" : `rank ${rank}${positionClass ? ` (${CLASS[positionClass] ?? positionClass})` : ""}`;
}

/**
 * One displacement (FR-CO-03a): before/after position, who took the slot (prominence and position
 * class), the citation gap and the concept gap — each row traceable to a stored capture.
 */
export function DisplacementCard({
  d,
  promptText,
  slug,
  highlighted,
  planCreated,
  busy,
  timeZone,
  onPlan,
  onCompare,
  onDismiss,
  onRestore,
}: {
  d: Displacement;
  /** The prompt's words, from the prompt list (the served row names the prompt by id). */
  promptText: string | null;
  slug: string;
  highlighted: boolean;
  planCreated: boolean;
  busy: boolean;
  timeZone: string;
  onPlan: () => void;
  onCompare: () => void;
  onDismiss: () => void;
  /** Undo a dismissal. Shown only on a dismissed loss, which replaces the Dismiss control. */
  onRestore?: () => void;
}) {
  const recovered = !!d.recovered_at;
  const dismissed = !!d.dismissed_at;
  return (
    <article id={`disp-${d.id}`} className={cx("rounded-lg border bg-surface p-4", highlighted ? "border-primary ring-2 ring-primary-soft" : "border-line", (recovered || dismissed) && "opacity-75")}>
      <header className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="tnum rounded-sm bg-critical-bg px-1.5 py-0.5 text-[11px] font-semibold text-critical">IMPACT {d.impact_score}</span>
        <span className="font-medium text-fg">{engineLabel(d.engine_key)}</span>
        {promptText && <span className="text-fg-2">· “{promptText}”</span>}
        <span className="ml-auto text-[12px] text-muted">
          detected {fmtDate(d.detected_at, timeZone)}
        </span>
        {recovered && <Badge tone="ok">recovered {fmtDate(d.recovered_at, timeZone)}</Badge>}
        {dismissed && <Badge tone="neutral">dismissed {fmtDate(d.dismissed_at, timeZone)}</Badge>}
      </header>
      <p className="mt-2 text-[13px] text-fg">
        You held <span className="font-semibold">{pos(d.before_position, d.before_position_class)}</span> → now <span className="font-semibold text-critical">{pos(d.after_position, d.after_position_class)}</span>
      </p>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <section>
          <h4 className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Who took it</h4>
          <ul className="space-y-1 text-[13px]">
            {d.takers.map((t) => (
              <li key={t.entity_label}>
                <span className="font-medium text-fg">{t.entity_label}</span> <span className="tnum text-muted">rank {t.position ?? "—"} · prominence {t.prominence.toFixed(2)}</span>{" "}
                <span className="text-muted">({CLASS[t.position_class] ?? t.position_class})</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h4 className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Citations they have, you don&apos;t</h4>
          <ul className="space-y-1 text-[13px]">
            {d.citation_gap.map((g) => (
              <li key={g.url}>
                <a href={g.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-primary-ink hover:underline">
                  {g.domain} <Icon name="external" size={11} />
                </a>
                <span className="block text-[12px] text-muted">held by {g.held_by.join(", ")}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h4 className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Concepts their sources cover, your page omits</h4>
          <ul className="space-y-1 text-[13px]">
            {d.concept_gap.map((c) => (
              <li key={c.concept}>
                <Link href={`/p/${slug}/geo?analysis=alignment`} className="font-medium text-fg hover:underline">
                  “{c.concept}”
                </Link>
                <span className="block text-[12px] text-muted">in {fmtPct(c.prevalence)} {METRIC_COPY.concept_gap_corpus}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <footer className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {planCreated ? (
          <Link href={`/p/${slug}/plan`} className="inline-flex h-8 items-center gap-1 rounded-md bg-ok-bg px-3 text-[13px] font-medium text-ok">
            <Icon name="check" size={13} /> Recovery plan created — view tasks <Icon name="arrowRight" size={12} />
          </Link>
        ) : (
          <Button size="sm" variant="primary" onClick={onPlan} disabled={busy || recovered || dismissed}>
            Create recovery plan ({d.recovery_task_count} tasks)
          </Button>
        )}
        <Button size="sm" onClick={onCompare}>
          <Icon name="columns" size={13} /> Evidence: both answers side by side
        </Button>
        {dismissed ? (
          <Button size="sm" variant="ghost" onClick={onRestore} disabled={busy || !onRestore}>
            Restore
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>
            Dismiss
          </Button>
        )}
      </footer>
    </article>
  );
}
