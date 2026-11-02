import type { ResultDocument } from "@/lib/api/contract";
import { cx } from "@/components/ui/cx";

type Highlight = ResultDocument["highlight_map"][number];

const KIND = { brand: "brand", competitor: "competitor", other: "other" } as const;
const SENTIMENT = new Set(["positive", "neutral", "negative"]);

const CLASS: Record<string, string> = {
  brand: "bg-primary-soft text-primary-ink underline decoration-primary decoration-2 underline-offset-2",
  competitor: "bg-warn-bg text-fg underline decoration-warn decoration-dotted decoration-2 underline-offset-2",
  other: "bg-surface-2 text-fg",
};

/**
 * The verbatim response with entity marks. Marks come ONLY from the stored offset map; the text is
 * rendered as text — engine-supplied HTML is never interpreted (FR-PA-06, ui-ux §9).
 */
export function HighlightedText({ text, highlights }: { text: string; highlights: Highlight[] }) {
  // A span that does not fit the text is dropped whole (never clamped): whole numbers only, 0 <= start < end <= length.
  const fits = (h: Highlight) => Number.isInteger(h.char_start) && Number.isInteger(h.char_end) && h.char_start >= 0 && h.char_start < h.char_end && h.char_end <= text.length;
  const sorted = [...highlights].filter(fits).sort((a, b) => a.char_start - b.char_start);
  const parts: React.ReactNode[] = [];
  let at = 0;
  sorted.forEach((h, i) => {
    if (h.char_start < at) return; // overlapping spans: keep the first
    if (h.char_start > at) parts.push(text.slice(at, h.char_start));
    // The class is a closed set of nine; anything else is drawn as a neutral "other" mark and never echoed into the DOM.
    const [k, s] = h.class.split("-");
    const type = KIND[k as keyof typeof KIND] ?? "other";
    const sentiment = SENTIMENT.has(s ?? "") ? s : "neutral";
    parts.push(
      <mark key={i} data-entity-id={h.entity_id ?? undefined} title={`${type} · ${sentiment}`} className={cx("rounded-sm px-0.5", CLASS[type])}>
        {text.slice(h.char_start, h.char_end)}
      </mark>,
    );
    at = h.char_end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <div className="text-sm/inherit leading-7 whitespace-pre-wrap text-fg">{parts}</div>;
}
