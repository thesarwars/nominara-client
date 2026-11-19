/**
 * The custom date range (STORY-090 AC9, FR-OVW-03): bounded by plan retention, with out-of-range dates REPORTED and explained, never silently clamped.
 * Silent clamping gives a view that does not match the dates requested with no sign why, so nothing here ever rewrites a date; it only says what is wrong.
 * Dates are `YYYY-MM-DD` strings; `today` is the caller's (workspace-timezone) day, so this module reads no clock.
 */
export interface DateRange {
  from: string;
  to: string;
}

export interface RangeBounds {
  /** The earliest selectable day; null when the plan has no limit or the limit is not known. */
  earliest: string | null;
  latest: string;
  /** `null` = not loaded yet. It is never assumed. */
  retentionDays: number | "unlimited" | null;
}

export type RangeProblem = { field: "from" | "to" | "range"; code: "before_retention" | "in_future" | "inverted" | "missing" | "invalid" | "retention_unknown"; message: string };

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day (2026-02-30 is not one). */
export function isDay(s: string): boolean {
  if (!ISO.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export function rangeBounds(retentionDays: number | "unlimited" | null, today: string): RangeBounds {
  return { earliest: typeof retentionDays === "number" ? shift(today, -retentionDays) : null, latest: today, retentionDays };
}

export function validateRange(r: DateRange, b: RangeBounds): RangeProblem[] {
  const out: RangeProblem[] = [];
  for (const field of ["from", "to"] as const) {
    if (!r[field]) out.push({ field, code: "missing", message: `Choose a ${field === "from" ? "start" : "end"} date.` });
    else if (!isDay(r[field])) out.push({ field, code: "invalid", message: `${field === "from" ? "Start" : "End"} is not a date (use YYYY-MM-DD).` });
  }
  if (out.length) return out;
  if (b.retentionDays === null) return [{ field: "range", code: "retention_unknown", message: "Your plan’s retention limit is not loaded yet, so a range cannot be checked." }];
  if (b.earliest !== null && r.from < b.earliest) out.push({ field: "from", code: "before_retention", message: `Your plan keeps ${b.retentionDays} days of history, so the earliest date is ${b.earliest}.` });
  if (r.to > b.latest) out.push({ field: "to", code: "in_future", message: `The latest date is today, ${b.latest}.` });
  if (r.from > r.to && !out.length) out.push({ field: "range", code: "inverted", message: "The start is after the end." });
  return out;
}

/**
 * The latest selectable day, as the API judges it: the LATER of the workspace-local day and the UTC day (its retention sweep deletes by the UTC date, so west of UTC
 * the local day can lag it). The API is the authority; this only keeps the picker's bounds from disagreeing with it.
 */
export function rangeToday(timeZone: string, now: Date = new Date()): string {
  let local = now.toISOString().slice(0, 10);
  try {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    if (isDay(p)) local = p;
  } catch {
    // an unknown zone name: the UTC day stands
  }
  const utc = now.toISOString().slice(0, 10);
  return local > utc ? local : utc;
}

/** The API's 400 for a refused range names the field in `details.issues[].path`; this reads those reasons by field. Anything else is not a range problem. */
export function serverRangeProblems(details: unknown): { from?: string; to?: string; range?: string } {
  const out: { from?: string; to?: string; range?: string } = {};
  const issues = (details as { issues?: { path?: unknown[]; message?: unknown }[] } | undefined)?.issues;
  if (!Array.isArray(issues)) return out;
  for (const i of issues) {
    const field = i.path?.[0];
    if (typeof i.message !== "string" || field === "topics") continue;
    if (field === "from" || field === "to") out[field] ??= i.message;
    else out.range ??= i.message;
  }
  return out;
}

/** Inclusive number of days in `from … to`. */
export function customRangeDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
}

/** The API's 400 for a refused topic selection (an unknown or foreign id, more than 50) names `topics` in `details.issues[].path`; this reads that reason. */
export function serverTopicProblem(details: unknown): string | undefined {
  const issues = (details as { issues?: { path?: unknown[]; message?: unknown }[] } | undefined)?.issues;
  if (!Array.isArray(issues)) return undefined;
  const hit = issues.find((i) => i.path?.[0] === "topics" && typeof i.message === "string");
  return hit?.message as string | undefined;
}
