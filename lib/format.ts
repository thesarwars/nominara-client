/**
 * Display rules shared by every surface (ui-ux §4, NFR-UI-06).
 * Absence is not zero: every formatter renders null as "—".
 */
export const DASH = "—";

const nf = (opts: Intl.NumberFormatOptions) => new Intl.NumberFormat("en-US", opts);

export function fmtScore(v: number | null | undefined): string {
  return v === null || v === undefined ? DASH : nf({ minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v);
}

export function fmtInt(v: number | null | undefined): string {
  return v === null || v === undefined ? DASH : nf({ maximumFractionDigits: 0 }).format(v);
}

/** A ratio in [0,1] as a percentage. */
export function fmtPct(ratio: number | null | undefined, digits = 0): string {
  return ratio === null || ratio === undefined
    ? DASH
    : `${nf({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(ratio * 100)}%`;
}

export function fmtSigned(v: number, digits = 1, suffix = ""): string {
  const s = nf({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(v));
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${s}${suffix}`;
}

export function fmtCredits(n: number): string {
  return `${fmtInt(n)} ${n === 1 ? "credit" : "credits"}`;
}

/** Workspace-timezone timestamp; callers put the UTC value in a tooltip (NFR-UI-06). */
export function fmtDateTime(iso: string | null | undefined, timeZone = "UTC"): string {
  if (!iso) return DASH;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(
    new Date(iso),
  );
}

export function fmtDate(iso: string | null | undefined, timeZone = "UTC"): string {
  if (!iso) return DASH;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", timeZone }).format(new Date(iso));
}

/** Whole calendar days from `iso` to `now`, both read as dates in `timeZone`, so the age always agrees with the date `fmtDate` shows. */
export function calendarDaysAgo(iso: string, timeZone = "UTC", now: number = Date.now()): number {
  const day = (t: number) => {
    const [y, m, d] = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(t)).split("-").map(Number);
    return Date.UTC(y!, m! - 1, d!);
  };
  return Math.max(0, Math.round((day(now) - day(new Date(iso).getTime())) / 86_400_000));
}

/** "MMM DD, YYYY · Nd ago" (or "today") in the workspace timezone: a verification kept from an earlier fetch must not read like a fresh one. Empty for an absent date. */
export function fmtVerifiedAge(iso: string | null | undefined, timeZone = "UTC", now: number = Date.now()): string {
  if (!iso) return "";
  const days = calendarDaysAgo(iso, timeZone, now);
  const year = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone }).format(new Date(iso));
  return `${fmtDate(iso, timeZone)}, ${year} · ${days === 0 ? "today" : `${days}d ago`}`;
}

export function fmtUtc(iso: string | null | undefined): string {
  return iso ? `${new Date(iso).toISOString().replace("T", " ").slice(0, 16)} UTC` : DASH;
}

/** Sentiment bands (scoring-models §6): >= 70 Positive · 45–69 Neutral · < 45 Negative. */
export type SentimentBand = "positive" | "neutral" | "negative";
export function sentimentBand(score: number | null | undefined): SentimentBand | null {
  if (score === null || score === undefined) return null;
  return score >= 70 ? "positive" : score >= 45 ? "neutral" : "negative";
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Sort key for ordering projects by their blended score; absent sorts last. Never displayed (the blend renders only with its engines). */
export function blendRank(row: { visibility_blended: number | null }): number {
  return row.visibility_blended ?? -1;
}
