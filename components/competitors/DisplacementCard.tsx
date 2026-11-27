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

function listNames(names: string[]) {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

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
    <article id={`disp-${d.id}`} className={cx("overflow-hidden rounded-lg border bg-surface p-4.5", highlighted ? "border-primary ring-2 ring-primary-soft" : "border-line", (recovered || dismissed) && "opacity-75")}>
      <header className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-ui">
        <span className="tnum rounded-sm bg-critical-bg px-1.5 py-0.5 font-mono text-2xs font-bold text-critical">IMPACT {d.impact_score}</span>
        <span className="font-semibold text-fg">{engineLabel(d.engine_key)}</span>
        {promptText && <span className="min-w-50 flex-1 text-fg">“{promptText}”</span>}
        <span className="ml-auto font-mono text-xs/inherit text-fg-2">detected {fmtDate(d.detected_at, timeZone)}</span>
        {recovered && <Badge tone="ok">recovered {fmtDate(d.recovered_at, timeZone)}</Badge>}
        {dismissed && <Badge tone="neutral">dismissed {fmtDate(d.dismissed_at, timeZone)}</Badge>}
      </header>
      <p className="mt-2.5 text-ui text-fg-2">
        You held <span className="font-semibold">{pos(d.before_position, d.before_position_class)}</span> → now <span className="font-semibold text-critical">{pos(d.after_position, d.after_position_class)}</span>
      </p>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <section>
          <h4 className="mb-2 font-mono text-2xs font-medium tracking-widest text-muted uppercase">Who took it</h4>
          <ul className="space-y-2 text-ui">
            {d.takers.map((t) => (
              <li key={t.entity_label} className="rounded-lg bg-canvas px-2.5 py-2">
                <span className="font-medium text-fg">{t.entity_label}</span> <span className="tnum font-mono text-xs/inherit text-muted">rank {t.position ?? "—"} · prominence {t.prominence.toFixed(2)}</span>{" "}
                <span className="text-muted">({CLASS[t.position_class] ?? t.position_class})</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h4 className="mb-2 font-mono text-2xs font-medium tracking-widest text-muted uppercase">Citations they have, you don&apos;t</h4>
          <ul className="space-y-2 text-ui">
            {d.citation_gap.map((g) => (
              <li key={g.url} className="rounded-lg border border-line px-2.5 py-2">
                <a href={g.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-primary-ink hover:underline">
                  {g.domain} <Icon name="external" size={11} />
                </a>
                <span className="block text-xs/inherit text-muted">held by {g.held_by.join(", ")}</span>
                {g.scope === "passage" && <span className="block text-xs/inherit text-muted">{METRIC_COPY.citation_scope_passage}</span>}
                {g.scope === "outside_passage" && <span className="block text-xs/inherit text-muted">{METRIC_COPY.citation_scope_outside_passage}</span>}
              </li>
            ))}
          </ul>
          {(d.passage_scoped_engines as readonly string[]).includes(d.engine_key) && (
            <p className="mt-2 text-xs/inherit text-muted">{METRIC_COPY.passage_precision_note.replace("{engines}", listNames(d.passage_scoped_engines.map((e) => engineLabel(e))))}</p>
          )}
        </section>
        <section>
          <h4 className="mb-2 font-mono text-2xs font-medium tracking-widest text-muted uppercase">Concepts their sources cover, your page omits</h4>
          <ul className="space-y-2 text-ui">
            {d.concept_gap.map((c) => (
              <li key={c.concept} className="rounded-lg border border-line px-2.5 py-2">
                <Link href={`/p/${slug}/geo?analysis=alignment`} className="font-medium text-fg hover:underline">
                  “{c.concept}”
                </Link>
                <span className="block text-xs/inherit text-muted">in {fmtPct(c.prevalence)} {METRIC_COPY.concept_gap_corpus}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <footer className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
        {planCreated ? (
          <Link href={`/p/${slug}/plan`} className="inline-flex h-8 items-center gap-1 rounded-md bg-ok-bg px-3 text-ui font-medium text-ok">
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
