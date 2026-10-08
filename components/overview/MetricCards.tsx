import Link from "next/link";
import type { Scorecards } from "@/lib/api/contract";
import { routeServed } from "@/lib/api/availability";
import type { RenderingAttributes } from "@/lib/api/pending";
import { engineLabel } from "@/lib/engines";
import { DASH, fmtInt, fmtPct } from "@/lib/format";
import { Delta, MetricLabel, SentimentPill } from "@/components/metrics";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import type { MetricKey } from "@/lib/copy/metrics";
import type { ReactNode } from "react";

function MetricCard({ k, value, delta, detail, badge, id }: { k: MetricKey; value: ReactNode; delta: ReactNode; detail: ReactNode; badge?: ReactNode; id?: string }) {
  return (
    <div id={id} className="flex scroll-mt-24 flex-col gap-1 rounded-lg border border-line bg-surface p-4 target:ring-2 target:ring-primary-soft">
      <div className="flex h-5 items-center justify-between">
        <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">
          <MetricLabel k={k} />
        </span>
        {badge}
      </div>
      <div className="flex items-baseline gap-2">
        <span className="tnum text-2xl font-semibold text-fg">{value}</span>
        {delta}
      </div>
      <div className="text-[12px] text-muted">{detail}</div>
    </div>
  );
}

/**
 * Five metric cards (FR-OVW-02): presence, share of voice, sentiment, citations, rendering
 * quality — each with a period delta that the server nulls below n=30 and the shared Delta hides.
 */
export function MetricCards({ sc, trackedEntities, rendering, base }: { sc: Scorecards; trackedEntities: number | null; rendering: RenderingAttributes | undefined; base: string }) {
  const m = sc.blended.metrics;
  const d = sc.blended.metrics_delta;
  const conf = sc.blended.confidence;
  const pts = (v: number | null) => (v === null ? null : v * 100);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <MetricCard
        k="presence"
        value={fmtPct(m.presence_rate)}
        delta={<Delta value={pts(d.presence_rate)} confidence={conf} digits={0} suffix="pt" />}
        detail={m.cells_total ? `${fmtInt(m.cells_present)} of ${fmtInt(m.cells_total)} answers` : "No answers measured yet"}
      />
      <MetricCard
        k="share_of_voice"
        value={fmtPct(m.share_of_voice, 1)}
        delta={<Delta value={pts(d.share_of_voice)} confidence={conf} suffix="pt" />}
        detail={trackedEntities ? `of ${trackedEntities} tracked` : DASH}
      />
      <MetricCard
        k="sentiment"
        value={m.sentiment_score === null ? DASH : fmtInt(m.sentiment_score)}
        delta={<Delta value={d.sentiment_score} confidence={conf} digits={0} />}
        detail={
          <span className="inline-flex items-center gap-2">
            <SentimentPill score={m.sentiment_score} showScore={false} />
            {m.mentions_total > 0 && <span>{fmtInt(m.mentions_total)} mentions</span>}
          </span>
        }
      />
      <MetricCard
        k="citations"
        value={m.cells_total ? fmtInt(m.citations_total) : DASH}
        delta={<Delta value={pts(d.citation_share)} confidence={conf} suffix="pt share" />}
        detail={m.cells_total ? `owned ${fmtInt(m.citations_owned)} · ${fmtPct(m.citation_share, 1)} owned share` : "No answers measured yet"}
      />
      <MetricCard
        k="rendering_quality"
        id="rendering"
        badge={<Badge tone="primary" className="py-0 leading-4">D4</Badge>}
        value={m.rendering_quality === null ? DASH : `${fmtInt(m.rendering_quality)}/100`}
        delta={<Delta value={d.rendering_quality} confidence={conf} digits={0} />}
        detail={
          rendering ? (
            <span className="flex flex-wrap items-center gap-x-2">
              {rendering.attributes.map((a) =>
                a.cause ? (
                  <Link key={a.key} href={`${base}/aux?finding=${a.cause.rule_code}`} title={`Missing because: ${a.cause.title} (${a.cause.rule_code})`} className="inline-flex items-center gap-0.5 text-primary-ink hover:underline">
                    {a.key} <Icon name="x" size={11} className="text-critical" /> ← {a.cause.rule_code}
                  </Link>
                ) : (
                  <span key={a.key} className="inline-flex items-center gap-0.5">
                    {a.key} <Icon name={a.present ? "check" : "x"} size={11} className={a.present ? "text-ok" : "text-critical"} title={a.present ? "shown" : "missing"} />
                  </span>
                ),
              )}
              <span className="w-full">Only {rendering.rich_rendering_engines.map((e) => engineLabel(e)).join(", ")} can show price and rating</span>
            </span>
          ) : routeServed.renderingQuality ? (
            DASH
          ) : (
            "Per-attribute detail isn’t available yet"
          )
        }
      />
    </div>
  );
}
