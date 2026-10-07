"use client";

import { METRIC_COPY, type MetricKey } from "@/lib/copy/metrics";
import { DASH, fmtSigned, sentimentBand, type SentimentBand } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";
import { Pop } from "@/components/ui/Overlay";
import { cx } from "@/components/ui/cx";

/** Every metric label opens its definition from the copy constants (FR-OVW-06, FR-ANL-01). */
export function MetricLabel({ k, className }: { k: MetricKey; className?: string }) {
  const c = METRIC_COPY[k];
  return (
    <Pop
      trigger={
        <button type="button" className={cx("inline-flex items-center gap-1 text-left underline decoration-line-strong decoration-dotted underline-offset-4 hover:decoration-muted", className)}>
          {c.label}
        </button>
      }
    >
      <p className="font-semibold text-fg">{c.label}</p>
      <p className="mt-1">{c.definition}</p>
      {"method_url" in c && (
        <a className="mt-2 inline-block text-primary-ink hover:underline" href={c.method_url}>
          How it’s computed
        </a>
      )}
    </Pop>
  );
}

/**
 * A period delta. Suppressed here, in the shared component, whenever confidence is low or the
 * value is null — so no screen can render a trend arrow below n=30 (ui-ux §4, NFR-UI-07).
 */
export function Delta({
  value,
  confidence,
  digits = 1,
  suffix = "",
  className,
}: {
  value: number | null | undefined;
  confidence?: "low" | "medium" | "high";
  digits?: number;
  suffix?: string;
  className?: string;
}) {
  if (value === null || value === undefined || confidence === "low") return null;
  const dir = value > 0 ? "up" : value < 0 ? "down" : "flat";
  const tone = dir === "up" ? "text-positive" : dir === "down" ? "text-negative" : "text-muted";
  return (
    <span className={cx("tnum inline-flex items-center gap-1 text-[12px] font-medium", tone, className)}>
      <Icon name={dir} size={9} />
      <span>{fmtSigned(value, digits, suffix)}</span>
    </span>
  );
}

export function ConfidenceTag({ confidence, n }: { confidence: "low" | "medium" | "high"; n?: number }) {
  return (
    <span className={cx("text-[12px]", confidence === "low" ? "text-warn" : "text-muted")}>
      <MetricLabel k="confidence" className="lowercase" />: {confidence}
      {n !== undefined && <span className="tnum"> · n = {new Intl.NumberFormat("en-US").format(n)}</span>}
    </span>
  );
}

const SENT: Record<SentimentBand, { label: string; glyph: "up" | "flat" | "down"; cls: string }> = {
  positive: { label: "Positive", glyph: "up", cls: "bg-positive-bg text-positive" },
  neutral: { label: "Neutral", glyph: "flat", cls: "bg-neutral-bg text-neutral" },
  negative: { label: "Negative", glyph: "down", cls: "bg-negative-bg text-negative" },
};

/** Sentiment is never colour alone: colour + glyph + word (NFR-UI-02). Null renders "—". */
export function SentimentPill({ score, showScore = true }: { score: number | null | undefined; showScore?: boolean }) {
  const band = sentimentBand(score);
  if (!band || score === null || score === undefined) return <span className="text-muted">{DASH}</span>;
  const s = SENT[band];
  return (
    <span className={cx("tnum inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[12px] font-medium", s.cls)}>
      {showScore && <span>{Math.round(score)}</span>}
      <Icon name={s.glyph} size={9} />
      <span>{s.label}</span>
    </span>
  );
}

/** Sentiment from a stored label (positive · neutral · negative · absent). Absent renders "—". */
export function SentimentLabel({ label }: { label: string | null | undefined }) {
  if (label !== "positive" && label !== "neutral" && label !== "negative") return <span className="text-muted">{DASH}</span>;
  const s = SENT[label];
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[12px] font-medium", s.cls)}>
      <Icon name={s.glyph} size={9} />
      <span>{s.label}</span>
    </span>
  );
}

/** Status pill: colour + glyph + word (NFR-UI-02). */
export function StatusPill({ tone, children }: { tone: "ok" | "warn" | "critical" | "info" | "neutral"; children: string }) {
  const map = {
    ok: "bg-ok-bg text-ok",
    warn: "bg-warn-bg text-warn",
    critical: "bg-critical-bg text-critical",
    info: "bg-info-bg text-info",
    neutral: "bg-surface-2 text-fg-2",
  } as const;
  const glyph = tone === "ok" ? "check" : tone === "warn" || tone === "critical" ? "alert" : "info";
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] font-medium", map[tone])}>
      <Icon name={glyph} size={11} />
      {children}
    </span>
  );
}
