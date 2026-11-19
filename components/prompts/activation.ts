import type { Problem } from "@/lib/api/contract";
import { entitlementRefusal } from "@/lib/plans/refusal";
import type { Shortfall } from "@/components/cost/ShortfallPanel";

/** How an activation (POST /prompts/activate, or PATCH out of `archived`) can be refused, mapped to what the screen must do. */
export type ActivationFailure =
  | { kind: "price_changed"; shown: number; recomputed: number | null }
  | { kind: "shortfall"; shortfall: Shortfall }
  | { kind: "superseded"; message: string }
  | { kind: "other"; message: string };

export const SUPERSEDED_COPY = "One of these prompts was reworded, so this is an old version of it. Nothing was charged. Refresh the list and pick the current version.";

/** `shown` is the figure the operator saw when they clicked. A 409 never retries by itself: the caller re-quotes and waits for a new click. */
export function activationFailure(p: Problem, shown: number): ActivationFailure {
  if (p.code === "price_changed") {
    const re = Number(p.details?.recomputed);
    return { kind: "price_changed", shown, recomputed: Number.isFinite(re) ? re : null };
  }
  if (p.code === "insufficient_credits") {
    const d = p.details ?? {};
    return { kind: "shortfall", shortfall: { required: Number(d.required ?? shown), available: Number(d.available ?? 0), packs: (d.packs as Shortfall["packs"]) ?? [] } };
  }
  if (p.details?.reason === "prompt_superseded") return { kind: "superseded", message: SUPERSEDED_COPY };
  const refusal = entitlementRefusal(p);
  if (refusal) return { kind: "other", message: `${refusal} Free up slots or add a project to make room.` };
  return { kind: "other", message: p.message };
}
