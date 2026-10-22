/**
 * The in-app paid plan change (STORY-184): pure decisions, no I/O.
 *
 * Nothing here computes money. `amount_due_now` is Stripe's decimal string and is only formatted; a limit or a price
 * is read from the server's answer, never from this file. Absence is not zero: a figure the server did not send makes
 * the confirmation unavailable ("partial"), it is never rendered as 0.
 */
import { ApiError } from "@/lib/api/errors";
import type { DowngradeExcessItem, PlanChangePreview, PlanQuote, Subscription } from "@/lib/api/contract";
import { TIERS, type Tier } from "@/lib/plans/snapshot";
import { PLAN_CHANGE_COPY } from "@/lib/copy/metrics";

export type StructuralExcess = Extract<DowngradeExcessItem, { kind: "structural" }>;
export type InformationalExcess = Exclude<DowngradeExcessItem, { kind: "structural" }>;

/**
 * STORY-077 (plans-and-entitlements.md §14): a projects or prompts excess is PAUSED at the cut-over and never blocks
 * (`effect: paused_at_period_end`); seats, competitors and API keys must be reduced first (`must_reduce`). An entry with
 * no `effect` (an older server) FAILS CLOSED: it blocks, and is never offered as a pause.
 */
export const pausedAtPeriodEnd = (x: StructuralExcess): boolean => (x as { effect?: unknown }).effect === "paused_at_period_end";

/** STORY-077 AC5: whether a row is paused BY A DOWNGRADE (the marker decides, and only on a paused row). */
export const pausedByDowngrade = (row: { status: string; paused_by_downgrade_at?: string | null }): boolean =>
  row.status === "paused" && typeof row.paused_by_downgrade_at === "string";

/** STORY-077 AC5: a downgrade pause reads differently from a person's pause. Null when the row is not paused. */
export function pauseLabel(row: { status: string; paused_by_downgrade_at?: string | null }): string | null {
  if (row.status !== "paused") return null;
  return pausedByDowngrade(row) ? PLAN_CHANGE_COPY.pausedByPlanLabel : PLAN_CHANGE_COPY.pausedByPersonLabel;
}

/**
 * STORY-077 review round 3: how many prompts the cut-over pauses in all, from the server's exact counts (each named
 * project's `items[].prompts`, plus `paused` on the two prompt keys). Null when any of those figures is absent (an older
 * server): absence is not zero, so no total is said.
 */
export function pausedPromptTotal(paused: readonly StructuralExcess[]): number | null {
  let total = 0;
  for (const x of paused) {
    if (x.key === "projects.max") {
      // Review round 4: the server names at most 100 paused projects while `paused` counts them all, so a list shorter
      // than `paused` (or no list) leaves prompts out of any sum. No total rather than an undercount said as exact.
      if (typeof x.paused !== "number" || (x.items?.length ?? 0) < x.paused) return null;
      for (const item of x.items ?? []) {
        if (typeof item.prompts !== "number") return null;
        total += item.prompts;
      }
    } else if (x.key === "prompts.max_total" || x.key === "prompts.max_per_project") {
      if (typeof x.paused !== "number") return null;
      total += x.paused;
    }
  }
  return total;
}

/**
 * STORY-077 review round 4: what a refused row action (403 entitlement_exceeded on PATCH /prompts/{id}) says. The resume
 * advice ("pause or archive an active prompt") fits only a RESUME - the row PATCH also sets the priority flag, whose
 * refusal (`scan.priority_subset_size`) is freed by removing priority, not by pausing. Any other refusal keeps the
 * server's own message.
 */
export function rowRefusalText(body: { status?: string; is_priority?: boolean }, details: Record<string, unknown> | undefined, serverMessage: string, fmt: (n: number) => string): string {
  if (body.status === "active") return resumeRefusalText(details, fmt);
  const limit = details?.limit;
  if (body.is_priority === true && details?.key === "scan.priority_subset_size" && typeof limit === "number" && Number.isFinite(limit)) return PLAN_CHANGE_COPY.priorityRefused(fmt(limit));
  return serverMessage;
}

/** STORY-077 review round 3: a refused resume (403 entitlement_exceeded) as one sentence, built from `details`. */
export function resumeRefusalText(details: Record<string, unknown> | undefined, fmt: (n: number) => string): string {
  const limit = details?.limit;
  if (typeof limit === "number" && Number.isFinite(limit)) {
    if (details?.key === "prompts.max_per_project") return PLAN_CHANGE_COPY.resumeRefusedPerProject(fmt(limit));
    if (details?.key === "prompts.max_total") return PLAN_CHANGE_COPY.resumeRefusedTotal(fmt(limit));
  }
  return PLAN_CHANGE_COPY.resumeRefusedUnknown;
}

/** A key for ONE opened confirmation. The wire wrapper never makes one: a retry must carry the same key (STORY-184 AC16). */
export function newPlanChangeKey(): string {
  return `plan-change-${crypto.randomUUID()}`;
}

// ---------------------------------------------------------------------------------------------- which control

/** `change`: a paid Stripe subscription moves in-app. `checkout`: hosted Checkout, as before. `unknown`: not decided yet. `denied`: the caller cannot read billing (billing:read), so the provider is unknowable: controls show by tier position, disabled with the reason. */
export type PlanMode = "change" | "checkout" | "unknown" | "denied";
export type Blocked = "plan_change_pending" | "cancellation_pending";
export type Control =
  | { kind: "none" }
  | { kind: "checkout" }
  | { kind: "talk" }
  | { kind: "portal_cancel" }
  | { kind: "change"; direction: "upgrade" | "downgrade"; blocked: Blocked | null };

const IN_APP_STATUSES: readonly string[] = ["active", "trialing", "past_due"];

/**
 * A Free or Enterprise workspace, and any workspace Stripe does not bill (operator, none), keeps hosted Checkout.
 * A paid workspace whose subscription has not been read yet is `unknown`: it must NOT fall back to Checkout, which a
 * paid Stripe workspace answers with a 409. `past_due` is in-app on purpose: the server refuses it with a reason the
 * dialog explains (update the payment method), which would be unreachable otherwise.
 */
export function planChangeMode(current: Tier, sub: Pick<Subscription, "provider" | "status"> | undefined, readDenied = false): PlanMode {
  if (current === "free" || current === "enterprise") return "checkout";
  if (readDenied) return "denied";
  if (!sub) return "unknown";
  return sub.provider === "stripe" && IN_APP_STATUSES.includes(sub.status) ? "change" : "checkout";
}

export function blockedBy(sub: Pick<Subscription, "cancel_at_period_end" | "pending_plan_change"> | undefined): Blocked | null {
  if (!sub) return null;
  if (sub.pending_plan_change) return "plan_change_pending";
  return sub.cancel_at_period_end ? "cancellation_pending" : null;
}

/** What each tier column shows. Enterprise is always "Talk to us"; Free, for a paid Stripe workspace, is a cancellation. */
export function tierControls(current: Tier, mode: PlanMode, blocked: Blocked | null): Record<Tier, Control> {
  const out = {} as Record<Tier, Control>;
  const here = TIERS.indexOf(current);
  for (const t of TIERS) {
    const i = TIERS.indexOf(t);
    if (t === current) out[t] = { kind: "none" };
    else if (t === "enterprise") out[t] = { kind: "talk" };
    else if (mode === "unknown") out[t] = { kind: "none" };
    else if (mode === "checkout") out[t] = i > here ? { kind: "checkout" } : { kind: "none" };
    else if (t === "free") out[t] = { kind: "portal_cancel" };
    else out[t] = { kind: "change", direction: i > here ? "upgrade" : "downgrade", blocked };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- the preview

export type PreviewView =
  | { kind: "upgrade"; quote: PlanQuote; amount: string; currency: string; estimate: { topUp: number; nextCycle: number } | null; creditsKept: boolean }
  | { kind: "downgrade"; effectiveAt: string | null; paused: StructuralExcess[]; lost: InformationalExcess[]; creditsKept: boolean }
  | { kind: "blocked"; effectiveAt: string | null; blocking: StructuralExcess[]; paused: StructuralExcess[]; lost: InformationalExcess[]; creditsKept: boolean }
  | { kind: "portal" }
  | { kind: "partial"; missing: "quote" | "excess" };

/**
 * One decision about what the dialog may offer. A downgrade is confirmable only when the server sent the excess list AND it
 * names no structural entry that must be reduced first (STORY-077: projects and prompts are paused at the period end and
 * are named, not blocking); a list that is absent, or a `blocked_by` the list does not explain, is "partial" (confirm
 * unavailable), never a clean 0. Blocking entries win over a `blocked_by` of null.
 */
export function previewView(p: PlanChangePreview): PreviewView {
  const creditsKept = p.purchased_credits_kept === true;
  if (p.blocked_by === "cancel_in_portal") return { kind: "portal" };
  if (p.direction === "upgrade") {
    if (!p.quote || typeof p.amount_due_now !== "string" || p.amount_due_now === "") return { kind: "partial", missing: "quote" };
    const e = p.credit_estimate;
    const estimate = e && Number.isFinite(e.top_up_now) && Number.isFinite(e.grant_at_next_cycle) ? { topUp: e.top_up_now, nextCycle: e.grant_at_next_cycle } : null;
    return { kind: "upgrade", quote: p.quote, amount: p.amount_due_now, currency: p.currency, estimate, creditsKept };
  }
  if (p.direction !== "downgrade" || !Array.isArray(p.exceeds)) return { kind: "partial", missing: "excess" };
  const structural = p.exceeds.filter((x): x is StructuralExcess => x.kind === "structural");
  const blocking = structural.filter((x) => !pausedAtPeriodEnd(x));
  const paused = structural.filter(pausedAtPeriodEnd);
  const lost = p.exceeds.filter((x): x is InformationalExcess => x.kind !== "structural");
  if (blocking.length > 0) return { kind: "blocked", effectiveAt: p.effective_at, blocking, paused, lost, creditsKept };
  if (p.blocked_by === "exceeds_limits") return { kind: "partial", missing: "excess" };
  return { kind: "downgrade", effectiveAt: p.effective_at, paused, lost, creditsKept };
}

/** Stripe's decimal string, formatted for display. It is not parsed into a computation. */
export function fmtMoney(amount: string, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(amount as `${number}`);
  } catch {
    return `${amount} ${currency.toUpperCase()}`;
  }
}

/** A date with its year, in the workspace timezone (NFR-UI-06; callers put the UTC value in a tooltip). */
export function fmtChangeDate(iso: string | null | undefined, timeZone = "UTC"): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone }).format(new Date(iso));
}

// ---------------------------------------------------------------------------------------------- refusals

export type RefusalKind = (typeof REFUSAL_REASONS)[keyof typeof REFUSAL_REASONS] | "rate_limited" | "forbidden";
export type Refusal = { kind: RefusalKind } | { kind: "exceeds"; excess: StructuralExcess[] } | { kind: "other"; message: string };

const REFUSAL_REASONS = {
  subscription_past_due: "past_due",
  cancellation_pending: "cancellation_pending",
  plan_change_pending: "plan_change_pending",
  change_scheduled: "change_scheduled",
  quote_changed: "quote_changed",
  payment_failed: "payment_failed",
  cancel_in_portal: "cancel_in_portal",
  downgrade_already_effective: "already_effective",
  plan_change_not_pending: "not_pending",
} as const;

/** Maps a failed call (an `ApiError` from `unwrap`) to the refusal the dialog explains. The server's `details.reason` decides. */
export function refusalOf(err: unknown): Refusal {
  if (!(err instanceof ApiError)) return { kind: "other", message: err instanceof Error ? err.message : "Something went wrong." };
  const { status, problem } = err;
  if (status === 429 || problem.code === "rate_limited") return { kind: "rate_limited" };
  const reason = typeof problem.details?.reason === "string" ? problem.details.reason : null;
  if (reason === "downgrade_exceeds_limits") {
    const list = Array.isArray(problem.details?.excess) ? (problem.details.excess as DowngradeExcessItem[]) : [];
    // The server lists only what must be reduced; a paused-at-period-end entry here would not explain a refusal.
    return { kind: "exceeds", excess: list.filter((x): x is StructuralExcess => x?.kind === "structural" && !pausedAtPeriodEnd(x)) };
  }
  if (reason && reason in REFUSAL_REASONS) return { kind: REFUSAL_REASONS[reason as keyof typeof REFUSAL_REASONS] };
  if (status === 403 || problem.code === "forbidden") return { kind: "forbidden" };
  return { kind: "other", message: problem.message };
}

// ---------------------------------------------------------------------------------------------- confirming

/**
 * Whether billing has really applied the change, as 0 or 1 against a baseline of 0 (undefined: not read yet). It is the OUTCOME,
 * never "the entitlement version moved": that moves for unrelated reasons (an add-on webhook, an operator override). An upgrade
 * has landed when the entitlements name the target plan; a downgrade when the subscription's pending change names the target.
 */
export function confirmSignal(direction: "upgrade" | "downgrade", target: Tier, planKey: string | undefined, sub: Pick<Subscription, "pending_plan_change"> | undefined): number | undefined {
  if (direction === "upgrade") return planKey === undefined ? undefined : planKey === target ? 1 : 0;
  if (!sub) return undefined;
  return sub.pending_plan_change?.target_plan_key === target ? 1 : 0;
}
