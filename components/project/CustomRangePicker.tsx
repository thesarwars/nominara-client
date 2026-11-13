"use client";

import { useId, useState } from "react";
import { rangeBounds, validateRange, type DateRange } from "@/lib/filters/custom-range";
import { Button } from "@/components/ui/Button";

const field = "h-8 rounded-md border bg-surface px-2 text-xs/inherit text-fg focus:border-primary focus:outline-none";

/**
 * The custom range (STORY-090 AC9): two dates bounded by plan retention. A date outside the bounds is explained beside its field and cannot be applied; it is
 * never clamped, so what is on screen is always what was typed. The same rule (lib/filters/custom-range) bounds the inputs and judges the value.
 */
export function CustomRangePicker({ from, to, retentionDays, today, onApply, serverProblems }: { from: string; to: string; retentionDays: number | "unlimited" | null; today: string; onApply: (r: DateRange) => void; serverProblems?: { from?: string; to?: string; range?: string } }) {
  const id = useId();
  const [draft, setDraft] = useState<DateRange>({ from, to });
  const bounds = rangeBounds(retentionDays, today);
  const problems = validateRange(draft, bounds);
  // A field that is still empty is not yet an error worth shouting; every other problem is shown the moment it exists.
  const shown = problems.filter((p) => p.code !== "missing");
  // The API's own refusal of the dates now applied (a 400 naming the field) is shown beside that field, kept until the dates change; the local rule goes first.
  const applied = draft.from === from && draft.to === to;
  const of = (f: "from" | "to") => shown.find((p) => p.field === f || (p.field === "range" && f === "to")) ?? (applied && serverProblems?.[f] ? { field: f, message: serverProblems[f]! } : applied && f === "to" && serverProblems?.range ? { field: "range" as const, message: serverProblems.range } : undefined);
  const note =
    retentionDays === null
      ? "Your plan’s retention limit is not loaded yet, so a range cannot be checked."
      : retentionDays === "unlimited"
        ? "Your plan has no history limit."
        : `Your plan keeps ${retentionDays} days of history, so the earliest date is ${bounds.earliest}.`;
  const input = (f: "from" | "to", label: string) => {
    const p = of(f);
    return (
      <label className="flex items-center gap-1.5 text-xs/inherit text-fg-2">
        {label}
        <input
          type="date"
          value={draft[f]}
          min={f === "from" ? (bounds.earliest ?? undefined) : (draft.from || bounds.earliest || undefined)}
          max={bounds.latest}
          aria-invalid={p ? true : undefined}
          aria-describedby={p ? `${id}-${f}-err` : `${id}-note`}
          onChange={(e) => setDraft({ ...draft, [f]: e.target.value })}
          className={`${field} ${p ? "border-critical" : "border-line"}`}
        />
      </label>
    );
  };
  return (
    <div role="group" aria-label="Custom range" className="flex flex-wrap items-center gap-2">
      {input("from", "From")}
      {input("to", "To")}
      <Button size="sm" variant="primary" disabled={problems.length > 0} onClick={() => onApply(draft)}>
        Apply range
      </Button>
      {retentionDays === null ? (
        <p id={`${id}-note`} role="status" className="basis-full text-2xs text-muted">
          {note}
        </p>
      ) : (
        <p id={`${id}-note`} className="basis-full text-2xs text-muted">
          {note}
        </p>
      )}
      {(["from", "to"] as const).map((f) => {
        const p = of(f);
        return p ? (
          <p key={f} id={`${id}-${f}-err`} className="basis-full text-2xs text-critical">
            {p.message}
          </p>
        ) : null;
      })}
    </div>
  );
}
