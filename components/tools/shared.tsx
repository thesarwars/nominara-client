"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Problem } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { problemMessage } from "@/lib/api/errors";
import { fmtCredits, fmtDateTime, fmtInt } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Icon, type IconName } from "@/components/ui/Icon";

/** The chip every tool result carries (FR-VS-05, FR-TL-08). */
export function NotTracked() {
  return (
    <Badge tone="neutral" className="shrink-0">
      <Icon name="ban" size={11} /> not tracked
    </Badge>
  );
}

const TOOL_ICON: Record<string, IconName> = { "Visibility Scan": "search", "Prompt Research": "list", "Competitor Finder": "target", "AUX Audit": "shield", "Schema Builder": "layers", "Compare Runs": "refresh" };

export function ToolHeader({ title, question, children }: { title: string; question: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <Link href="/tools" className="inline-flex min-h-6 w-fit items-center gap-1 font-mono text-2xs tracking-widest text-muted uppercase hover:text-fg">
          <Icon name="chevronRight" size={11} className="rotate-180" /> Tools
        </Link>
        <h1 className="flex items-center gap-3 text-3xl leading-tight font-semibold tracking-tight text-fg">
          {TOOL_ICON[title] && (
            <span className="grid size-10 place-items-center rounded-lg border border-line bg-surface text-fg-2">
              <Icon name={TOOL_ICON[title]!} size={18} />
            </span>
          )}
          {title}
        </h1>
        <p className="text-ui text-fg-2">{question}</p>
      </div>
      <p className="ml-auto rounded-full border border-dashed border-line-strong px-2.5 py-1 text-xs/inherit font-medium text-fg-2">Results are not scored into projects · {METRIC_COPY.scheduled_tracking_continues}</p>
      {children}
    </header>
  );
}

/** Verbatim notes from the stored snapshot: what was done and what was not checked. */
export function Notes({ notes }: { notes: string[] }) {
  return (
    <ul className="space-y-1 rounded-md bg-surface-2 px-3 py-2 text-xs/inherit text-fg-2">
      {notes.map((n) => (
        <li key={n} className="flex gap-1.5">
          <Icon name="info" size={12} className="mt-0.5 text-muted" />
          {n}
        </li>
      ))}
    </ul>
  );
}

/** `**brand**` markers in a stored excerpt become marks — text-only, never HTML. */
export function Excerpt({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") ? (
          <mark key={i} className="rounded-sm bg-primary-soft px-0.5 font-medium text-primary-ink">
            {p.slice(2, -2)}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/**
 * The in-place remedy for a refused run: insufficient credits shows the split and both packs; the
 * daily cap says when it resets and that buying credits will not lift it (FR-SCAN-01i/j).
 */
/** The daily lookup meter as one line (STORY-095 AC12): its own limit, apart from credits, shared, with when it resets; a plan with no cap says so (null is not 0). */
export function dailyLine(m: { used: number; cap: number | null; resetsAt: string | null }, tz: string): string {
  if (m.cap === null) return `Daily scans: ${fmtInt(m.used)} today, no daily cap on your plan`;
  return `Daily scans: ${fmtInt(m.used)} of ${fmtInt(m.cap)} today, shared by every capture-backed tool${m.resetsAt ? `; resets ${fmtDateTime(m.resetsAt, tz).split(",")[0]}` : ""}; buying credits does not lift it`;
}

export function Refusal({ problem, tz, counters }: { problem: Problem; tz: string; counters?: { available: number | null; daily?: { used: number; limit: number } } }) {
  const d = (problem.details ?? {}) as { required?: number; available?: number; packs?: { key: string; credits: number; price_usd: string }[]; resets_at?: string; recomputed?: number; used?: number; limit?: number };
  if (problem.code === "insufficient_credits")
    return (
      <div role="alert" className="space-y-2 rounded-md border border-line p-3 text-ui">
        <p className="font-medium text-fg">
          Short by {fmtCredits((d.required ?? 0) - (d.available ?? 0))} — this needs {fmtCredits(d.required ?? 0)}, you have {fmtInt(d.available ?? 0)}.
        </p>
        <ul className="flex flex-wrap gap-2">
          {(d.packs ?? []).map((p) => (
            <li key={p.key}>
              <Link href={`/settings/billing?pack=${p.key}`} className="inline-flex h-8 items-center gap-1 rounded-md border border-line-input px-3 text-xs/inherit font-medium text-fg-2 hover:bg-surface-2">
                {fmtCredits(p.credits)} · ${p.price_usd} <Icon name="arrowRight" size={12} />
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-xs/inherit text-muted">{METRIC_COPY.scheduled_tracking_continues}</p>
      </div>
    );
  if (problem.code === "daily_limit_reached") {
    const used = d.used ?? counters?.daily?.used;
    const limit = d.limit ?? counters?.daily?.limit;
    return (
      <div role="alert" className="space-y-2 rounded-md border border-line p-3 text-ui">
        <p className="font-medium text-fg">{problem.message}</p>
        <ul className="space-y-1 text-xs/inherit text-fg-2">
          <li>
            <span className="font-medium text-fg">Daily scans</span>: {used !== undefined && limit !== undefined ? `${fmtInt(used)} of ${fmtInt(limit)} used today` : "limit reached"}. Resets {fmtDateTime(d.resets_at ?? null, tz)}.
          </li>
          <li>
            <span className="font-medium text-fg">Credits</span>: {counters?.available != null ? `${fmtInt(counters.available)} available` : "balance shown on your billing page"} — a separate limit.
          </li>
        </ul>
        <p className="text-xs/inherit text-fg-2">
          The daily limit is shared by every capture-backed tool, and buying credits will not lift it.{" "}
          <Link href="/settings/plan" className="text-primary-ink hover:underline">
            Compare plans
          </Link>
        </p>
      </div>
    );
  }
  return (
    <p role="alert" className="rounded-md bg-critical-bg px-3 py-2 text-ui text-critical">
      {problemMessage(problem)}
    </p>
  );
}
