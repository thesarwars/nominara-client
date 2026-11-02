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
- Observed spread: prompts expose only `stability_score`. Needs e.g. `stability_spread {min,max,samples}`.
- Per-topic performance (analytics rejects `topics`), reclustering that keeps edited labels (API-side test).
- Search Console candidate flow; displacement diagnosis page content (STORY-092).
- Open question: `evidence_char_end` inclusive or exclusive. The drawer and demo treat it as inclusive; the API arbiter bounds it with `> length` (exclusive reading). Needs an owner/API answer.

## Pixels
`design-literal-sweep-visual` /p/stripe-payments/prompts fails: intended change from the presence fix (values and worst-first order move). Not rebaselined.
Because `pixels` is a dependency project, a plain run skips the other 69; they were run with `--project=chromium --no-deps` (69 pass).

## Doc changes needed
- STORY-091 status table: the Partial rows now covered (cap paths, header counts, URL round trip, displacement link, drawer content, unstable note, keyboard flow, adversarial suite). Add the matrix presence rule (failed is not absent) to page-inventory section 6.
