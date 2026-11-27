import type { MatrixCell as Cell } from "@/lib/api/contract";
import { POSITION_CLASS_WORD, REFUSED_FLAG } from "@/lib/copy/metrics";
import { DASH, fmtDateTime } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

const SENT = {
  positive: { glyph: "up", cls: "text-positive", word: "Positive" },
  neutral: { glyph: "flat", cls: "text-neutral", word: "Neutral" },
  negative: { glyph: "down", cls: "text-negative", word: "Negative" },
} as const;

function age(ms: number): string {
  const h = Math.round(ms / 3_600_000);
  return h < 1 ? "under 1h" : `${h}h`;
}

/**
 * One prompt × engine cell (FR-PA-01a): rank · share of voice · sentiment glyph · cache state.
 * "We could not ask" (failed) and "the engine did not mention you" (absent) look different.
 */
export function MatrixCell({ cell, timeZone, onOpen, engineDisabled = false }: { cell: Cell; timeZone: string; onOpen: () => void; engineDisabled?: boolean }) {
  // `skipped` is a cache layer ANSWERING the cell (matrix-response.schema.ts): it has a row and an answer.
  if (cell.status === "pending" || cell.status === "captured") {
    // An engine the catalog has switched off will not answer a PENDING cell: "waiting" would promise a capture that is not coming.
    // A `captured` cell already holds an answer awaiting the parse stage, which does not depend on the engine.
    if (engineDisabled && cell.status === "pending") return <span className="inline-flex min-h-11 w-21 flex-col items-center justify-center gap-px rounded-lg border border-line bg-canvas px-1 font-mono text-2xs text-subtle" title="This engine is not running, so nothing will be captured for this cell."><Icon name="ban" size={12} /> not running</span>;
    return <span className="inline-flex min-h-11 w-21 items-center justify-center rounded-lg border border-line bg-canvas font-mono text-ui text-subtle" title="Waiting for the first capture">…</span>;
  }
  if (cell.status === "failed" || cell.status === "blocked")
    return (
      <span className="inline-flex min-h-11 w-21 flex-col items-center justify-center gap-px rounded-lg border border-line bg-canvas px-1 text-critical" title={`Capture failed (${cell.error_code ?? cell.status})${cell.last_success_at ? ` · last success ${fmtDateTime(cell.last_success_at, timeZone)}` : ""}`}>
        <Icon name="ban" size={14} />
        <span className="sr-only">capture failed</span>
        <span aria-hidden className="font-mono text-2xs text-muted">failed</span>
      </span>
    );
  const cached = cell.cache_layer && cell.cache_layer !== "live";
  const demo = cell.data_source === "demo" || cell.data_source === "mixed" ? ` ${cell.data_source === "demo" ? "Demo" : "Mixed"} data.` : "";
  // Absence is not zero: a null figure is "not measured" and is drawn as a dash, never as 0 or "not mentioned".
  const sov = cell.sov === null ? null : `${Math.round(cell.sov * 100)}%`;
  const age_ = cached && cell.cache_age_ms !== null ? `, cached ${age(cell.cache_age_ms)}` : cached ? ", cached" : "";
  // STORY-091 AC5: the parse's own flags tell a refusal from any other absence, and `position_class` says where the brand sits (null: nothing places it, so nothing is said).
  const refused = cell.brand_present === false && !!cell.flags?.includes(REFUSED_FLAG);
  const placed = cell.brand_present && cell.position_class ? `, placed as a ${POSITION_CLASS_WORD[cell.position_class]}` : "";
  const label =
    cell.brand_present === null
      ? `Not measured${age_}. Open the answer.${demo}`
      : cell.brand_present
        ? `Rank ${cell.brand_rank_position ?? "not stated"}, share of voice ${sov ?? "not measured"}, ${cell.sentiment_label ?? "sentiment not measured"}${placed}${age_}. Open the answer.${demo}`
        : refused
          ? `Engine refused to answer${age_}. Open the answer.${demo}`
          : `Not mentioned${age_}. Open the answer.${demo}`;
  const s = cell.sentiment_label && cell.sentiment_label !== "absent" ? SENT[cell.sentiment_label] : null;
  const tile = "tnum flex min-h-11 w-21 flex-col items-center justify-center gap-px rounded-lg border px-1 py-1 text-center";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      title={[cell.captured_at ? `Captured ${fmtDateTime(cell.captured_at, timeZone)}` : null, placed ? `Placed as a ${POSITION_CLASS_WORD[cell.position_class!]}` : null].filter(Boolean).join(" · ") || undefined}
      className={cx(tile, "cursor-pointer hover:border-fg focus-visible:border-fg", cell.brand_present ? "border-line bg-surface" : "border-line bg-canvas")}
    >
      {cell.brand_present ? (
        <>
          <span className="flex items-center gap-1 text-ui font-semibold text-fg">
            <span className="font-mono">{cell.brand_rank_position !== null ? `#${cell.brand_rank_position}` : DASH}</span>
            {s && <Icon name={s.glyph} size={9} className={s.cls} />}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-2xs text-muted">
            {sov ?? DASH}
            {cached && <Icon name="clock" size={11} className="text-muted" />}
          </span>
        </>
      ) : refused ? (
        <span className="font-mono text-2xs text-muted">refused</span>
      ) : (
        <>
          <span className="text-ui font-semibold text-muted">—</span>
          <span className="inline-flex items-center gap-1 font-mono text-2xs text-muted">
            {cell.brand_present === null ? "not measured" : "absent"}
            {cached && <Icon name="clock" size={11} className="text-muted" />}
          </span>
        </>
      )}
    </button>
  );
}

export function MatrixLegend() {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs/inherit text-fg-2">
      <span className="inline-flex items-center gap-1">
        <b className="font-mono font-semibold text-fg">#1</b> rank
      </span>
      <span className="inline-flex items-center gap-1">
        <b className="font-mono font-semibold text-fg">%</b> share of voice
      </span>
      <span className="inline-flex items-center gap-1 text-positive">
        <Icon name="up" size={9} /> Pos
      </span>
      <span className="inline-flex items-center gap-1 text-neutral">
        <Icon name="flat" size={9} /> Neu
      </span>
      <span className="inline-flex items-center gap-1 text-negative">
        <Icon name="down" size={9} /> Neg
      </span>
      <span>— not mentioned</span>
      <span className="inline-flex items-center gap-1 text-critical">
        <Icon name="ban" size={12} /> <span className="text-fg-2">capture failed</span>
      </span>
      <span className="inline-flex items-center gap-1">
        <Icon name="clock" size={11} /> cached (true capture time on hover)
      </span>
      <span className="ml-auto text-muted">Click any cell for the verbatim answer</span>
    </p>
  );
}
