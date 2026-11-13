import type { ReparseDiff } from "@/lib/api/contract";
import { DASH, fmtPct } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";

type Snap = ReparseDiff["before"];

const yesNo = (v: boolean | null) => (v === null ? DASH : v ? "Yes" : "No");
const num = (v: number | null) => (v === null ? DASH : String(v));

/** One row per scored field. Every value is text; a null is a dash on its side (absence is not zero), and null to a number is a change. */
const FIELDS: { label: string; show: (s: Snap) => string; same?: (a: Snap, b: Snap) => boolean }[] = [
  { label: "Mentioned", show: (s) => yesNo(s.brand_present) },
  { label: "Rank", show: (s) => num(s.brand_rank_position) },
  { label: "Share of voice", show: (s) => fmtPct(s.share_of_voice) },
  { label: "Sentiment", show: (s) => s.sentiment_label ?? DASH },
  { label: "Citations", show: (s) => `${s.citation_count} (${s.owned_citation_count} owned)` },
  { label: "Normalizer", show: (s) => s.normalizer_version },
  { label: "Scoring version", show: (s) => s.scoring_version },
];

const labels = (s: Snap) => new Set(s.entities.map((e) => e.label));
const key = (e: Snap["entities"][number]) => `${e.entity_type}|${e.label}|${e.occurrences}|${e.prominence}|${e.sentiment_label}|${e.position_class ?? ""}`;

/**
 * The before-and-after of re-scoring a stored capture (FR-PA-08, STORY-091 AC18): the API returns both snapshots, so the drawer shows both. The change is said in
 * a word and a glyph, never by colour alone, and nothing here reads as a new measurement: no capture was made and 0 credits were charged.
 */
export function ReparseDiffView({ diff }: { diff: ReparseDiff }) {
  const { before, after } = diff;
  const rows = FIELDS.map((f) => {
    const b = f.show(before);
    const a = f.show(after);
    return { label: f.label, b, a, changed: b !== a };
  });
  const bl = labels(before);
  const al = labels(after);
  const added = [...al].filter((l) => !bl.has(l));
  const removed = [...bl].filter((l) => !al.has(l));
  const entityChanged = added.length > 0 || removed.length > 0 || before.entities.map(key).sort().join("\n") !== after.entities.map(key).sort().join("\n");
  return (
    <section aria-label="Re-parse result" className="space-y-2 rounded-md bg-surface-2 px-3 py-2 text-ui text-fg-2">
      <h3 className="font-medium text-fg">
        Re-parsed from the stored capture with scoring {diff.scoring_version}
      </h3>
      <p role="status">{diff.changed ? "The result changed." : "No change: the stored capture scores the same."} No new capture was made and 0 credits were charged.</p>
      <table className="w-full text-left text-xs/inherit" aria-label="Before and after the re-parse">
        <thead className="text-2xs text-muted">
          <tr>
            <th className="py-1 pr-2 font-medium">Field</th>
            <th className="py-1 pr-2 font-medium">Before</th>
            <th className="py-1 pr-2 font-medium">After</th>
            <th className="py-1 font-medium">Change</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="py-1 pr-2 font-normal text-fg">
                {r.label}
              </th>
              <td className="tnum py-1 pr-2">{r.b}</td>
              <td className="tnum py-1 pr-2">{r.a}</td>
              <td className="py-1">
                <Change changed={r.changed} />
              </td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="py-1 pr-2 font-normal text-fg">
              Entities
            </th>
            <td className="tnum py-1 pr-2">{before.entities.length}</td>
            <td className="tnum py-1 pr-2">{after.entities.length}</td>
            <td className="py-1">
              <Change changed={entityChanged} />
              {added.length > 0 && <span className="block">added: {added.join(", ")}</span>}
              {removed.length > 0 && <span className="block">removed: {removed.join(", ")}</span>}
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function Change({ changed }: { changed: boolean }) {
  return changed ? (
    <span className="inline-flex items-center gap-1 font-medium text-warn">
      <Icon name="alert" size={11} /> changed
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted">
      <Icon name="check" size={11} /> unchanged
    </span>
  );
}
