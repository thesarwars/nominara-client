/**
 * The pure half of the command bar's entity index: types, trigrams and the search. It imports nothing that calls the API, so the demo
 * backend's command route (and through it the portal build) can use the grammar without pulling in a server-action module (lib/api/command.ts).
 */
import type { CommandEntityIndex } from "@/lib/api/contract";

export type EntityIndexEntry = CommandEntityIndex["entities"][number];
export type EntityKind = EntityIndexEntry["kind"];

export interface IndexedEntity extends EntityIndexEntry {
  /** Lower-cased name and its trigram set, computed once when the index is built, not per keystroke. */
  readonly lower: string;
  readonly grams: ReadonlySet<string>;
}
export interface EntityIndex {
  readonly entries: readonly IndexedEntity[];
  /** Which kinds the API cut at its bound: a miss in one of these is "not in the index", never "no such entity". */
  readonly truncated: CommandEntityIndex["truncated"];
}

export function trigrams(s: string): Set<string> {
  const t = `  ${s.toLowerCase()} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}

/** Fraction of `a`'s trigrams found in `b`, in [0,1]: how much of what was typed is explained by the name. */
export function similarity(a: string, b: string): number {
  return overlap(trigrams(a), trigrams(b));
}
export function overlap(A: ReadonlySet<string>, B: ReadonlySet<string>): number {
  let hit = 0;
  for (const x of A) if (B.has(x)) hit++;
  return hit / Math.max(A.size, 1);
}

/** Below this, a typed fragment is explained by too little of a name to call it a match. */
const MIN_SCORE = 0.6;
const MIN_CHARS = 3;

export function searchIndex(index: EntityIndex, text: string, max = 6): IndexedEntity[] {
  const q = text.trim().toLowerCase();
  if (q.length < MIN_CHARS) return [];
  const qGrams = trigrams(q);
  const scored: { e: IndexedEntity; s: number }[] = [];
  for (const e of index.entries) {
    const s = q.includes(e.lower) ? 1 : e.lower.includes(q) ? 0.9 : overlap(qGrams, e.grams);
    if (s >= MIN_SCORE) scored.push({ e, s });
  }
  return scored.sort((a, b) => b.s - a.s || a.e.name.length - b.e.name.length).slice(0, max).map((x) => x.e);
}

