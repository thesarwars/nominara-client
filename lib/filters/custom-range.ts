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
