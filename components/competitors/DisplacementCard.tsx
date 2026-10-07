"use client";

import Link from "next/link";
import type { Displacement } from "@/lib/api/pending";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtPct } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

const CLASS: Record<string, string> = { recommendation: "recommendation clause", ranked: "ranked", neutral_list: "neutral list", also_consider: "also consider", caveat: "caveat" };

function pos(x: { rank: number | null; position_class: string | null }) {
  return x.rank === null ? "absent" : `rank ${x.rank}${x.position_class ? ` (${CLASS[x.position_class] ?? x.position_class})` : ""}`;
}

/**
 * One displacement (FR-CO-03a): before/after position, who took the slot (prominence and position
 * class), the citation gap and the concept gap — each row traceable to a stored capture.
 */
export function DisplacementCard({
  d,
  slug,
  highlighted,
  planCreated,
  busy,
  timeZone,
  onPlan,
  onCompare,
  onDismiss,
}: {
  d: Displacement;
  slug: string;
  highlighted: boolean;
  planCreated: boolean;
  busy: boolean;
  timeZone: string;
  onPlan: () => void;
  onCompare: () => void;
  onDismiss: () => void;
}) {
  const recovered = !!d.recovered_at;
  return (
    <article id={`disp-${d.event_id}`} className={cx("rounded-lg border bg-surface p-4", highlighted ? "border-primary ring-2 ring-primary-soft" : "border-line", recovered && "opacity-75")}>
      <header className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="tnum rounded-sm bg-critical-bg px-1.5 py-0.5 text-[11px] font-semibold text-critical">IMPACT {d.impact_score}</span>
        <span className="font-medium text-fg">{engineLabel(d.engine_key)}</span>
        <span className="text-fg-2">· “{d.prompt_text}”</span>
        <span className="ml-auto text-[12px] text-muted">
          {fmtDate(d.previous_at, timeZone)} → {fmtDate(d.detected_at, timeZone)}
        </span>
        {recovered && <Badge tone="ok">recovered {fmtDate(d.recovered_at, timeZone)}</Badge>}
      </header>
      <p className="mt-2 text-[13px] text-fg">
        You held <span className="font-semibold">{pos(d.before)}</span> → now <span className="font-semibold text-critical">{pos(d.after)}</span>
      </p>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <section>
          <h4 className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Who took it</h4>
          <ul className="space-y-1 text-[13px]">
            {d.takers.map((t) => (
              <li key={t.label}>
                <span className="font-medium text-fg">{t.label}</span> <span className="tnum text-muted">rank {t.rank ?? "—"} · prominence {t.prominence.toFixed(2)}</span>{" "}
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
                <a href={`https://${g.url}`} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-primary-ink hover:underline">
                  {g.url} <Icon name="external" size={11} />
                </a>
                <span className="block text-[12px] text-muted">
                  held by {g.held_by.join(", ")} · {g.note}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h4 className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Concepts their sources cover, your page omits</h4>
          <ul className="space-y-1 text-[13px]">
            {d.concept_gap.map((c) => (
              <li key={c.phrase}>
                <Link href={`/p/${slug}/geo?analysis=alignment`} className="font-medium text-fg hover:underline">
                  “{c.phrase}”
                </Link>
                <span className="block text-[12px] text-muted">
                  in {fmtPct(c.corpus_doc_ratio)} of cited passages · absent from {c.absent_from}
                </span>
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
          <Button size="sm" variant="primary" onClick={onPlan} disabled={busy || recovered}>
            Create recovery plan ({d.recovery_task_count} tasks)
          </Button>
        )}
        <Button size="sm" onClick={onCompare}>
          <Icon name="columns" size={13} /> View both answers side by side
        </Button>
        <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>
          Dismiss
        </Button>
      </footer>
    </article>
  );
}
