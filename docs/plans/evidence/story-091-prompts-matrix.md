# STORY-091 Prompts matrix and Live Answer drawer — evidence (2026-11-02)

Tests: `tests/story-091-highlight-adversarial.test.tsx` (s14, s15), `tests/story-091-prompts-matrix.test.tsx` (s1-s6, s9-s12, s18, s19, per-engine states), `tests/story-091-drawer.test.tsx` (s13, s14, s16-s19). Red logs: `plans-7day/logs/091-red-*.log`.

## Defects found and fixed
- Row "Presence" counted failed captures as absences and ignored cache-answered cells: an outage read as a visibility collapse. Now only cells with `brand_present !== null` count; a row with none shows a dash. The "Not mentioned anywhere" filter needs one measured absence.
- HighlightedText accepted fractional offsets and echoed the class string into `title`; offsets must now be whole numbers with 0 <= start < end <= length, and the class is a closed set of nine.
- The drawer quoted an evidence span even when its offsets did not fit the answer (a negative start slices from the end). It now quotes nothing.
- `components/ui/Drawer.tsx`: Radix returned focus to an empty trigger, so focus fell to the page on close. It now returns to the element focused at open (shared by every drawer).

## Added
- Per-engine honest state on the matrix: a column for an engine the catalog marks `disabled` says "not running" (its empty cells too, instead of "waiting"); degraded/delayed engines are named. Source: GET /v1/engines/status (existing; one request, shared cache).
- Drawer unstable-prompt note (engine varies, stability figure, not a Nominara error).
- The no-raw-HTML guarantee is a vitest source scan (decision 19 style), not an ESLint rule.

## Not built (missing contract, not invented)
- Matrix page size / budget: GET /v1/projects/{id}/matrix takes no query types, no limit or cursor, no filters; no perf harness. AC "page within server budget" stays open.
- Position-class and per-cell position class: matrix cell has no field. Needs `position_class` on each cell.
- Observed spread (STORY-091 s18 / FR-PA-07 AC must be marked Partial in the story file, not [x]): prompts expose only `stability_score`. Needs e.g. `stability_spread {min,max,samples}`.
- Per-topic performance (analytics rejects `topics`), reclustering that keeps edited labels (API-side test).
- Search Console candidate flow; displacement diagnosis page content (STORY-092).
- Settled, not open: `evidence_char_end` is half-open (`api/src/lib/parser/normalize.ts` Span; `assertValidSpan` rejects only `end > text.length`). Drawer and demo use `slice(start, end)`.

## Pixels
`design-literal-sweep-visual` /p/stripe-payments/prompts fails: intended change from the presence fix (values and worst-first order move). Not rebaselined.
Because `pixels` is a dependency project, a plain run skips the other 69; they were run with `--project=chromium --no-deps` (69 pass).

## Doc changes needed
- STORY-091 status table: the Partial rows now covered (cap paths, header counts, URL round trip, displacement link, drawer content, unstable note, keyboard flow, adversarial suite). Add the matrix presence rule (failed is not absent) to page-inventory section 6.

## Review round 1
- Stability threshold is now ONE constant, `UNSTABLE_STABILITY_BELOW = 0.5` (FR-PA-07; edge-cases-and-slos §Stability score), in `lib/copy/metrics.ts`, with the unstable wording in `UNSTABLE_PROMPT_COPY`; the matrix row, the `stability=unstable` filter and the drawer all read it. It was 0.6 in both places. Boundary tests: 0.49 flags, 0.5 and 0.55 do not.
- A disabled engine's `captured` cell is no longer labelled "not running"; only `pending` is.
- Evidence quote: `evidence_char_end` is read as INCLUSIVE and quoted only when `end < text.length`. Still OPEN with the API owner: the parser arbiter bounds it with `> length` (which reads as exclusive). Until answered, a span ending exactly at text length is not quoted (safe direction).
- Shared-file note: `components/ui/Drawer.tsx` (onOpenAutoFocus focus restore) and `components/project/useDegradedEngines.ts` are not named in the story's Technical Notes; both changes are STORY-091-driven. Docs repo needs the STORY-091 status-table update, and HighlightedText.tsx plus the evidence slice in LiveAnswerDrawer.tsx need a second-engineer (dangerous-area-auditor) review.
- Pixel spec /p/stripe-payments/prompts differs from its baseline (1440x4167 -> 1440x3927, 114039 px). Inspected expected vs actual: Presence column values (failed cells no longer count as absent, so e.g. 0.33 -> 0.40), worst-first row order, and fewer "unstable" row flags (threshold 0.6 -> 0.5, which accounts for the 240px height drop). No engine header badge appears. Evidence PNGs in plans-7day/logs/091-r1-pixel-evidence/. Snapshot NOT updated: needs owner OK.
