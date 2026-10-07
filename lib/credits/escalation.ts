/**
 * When a credit-spending action needs the confirmation modal (plans-and-entitlements §7).
 * The server's own `confirmation.required` (POST /runs/estimate) wins when it is available; this
 * mirrors the same thresholds for surfaces that price on the client (tools, command bar).
 */
export const ESCALATION = {
  absoluteCredits: 25,
  shareOfBalance: 0.1,
  balanceFloor: 50,
} as const;

export interface EscalationInput {
  debit: number;
  available: number;
  projectCount?: number;
  zeroProjectTier: boolean;
}

export function requiresConfirmation({ debit, available, projectCount = 1, zeroProjectTier }: EscalationInput): boolean {
  if (debit <= 0) return false;
  return (
    zeroProjectTier ||
    debit > ESCALATION.absoluteCredits ||
    debit > available * ESCALATION.shareOfBalance ||
    projectCount > 1 ||
    available - debit < ESCALATION.balanceFloor
  );
}

/** Credit chip thresholds (ui-ux §1): amber below 25% of the grant, red below 10%. */
export function creditTone(available: number, grant: number | null): "normal" | "amber" | "red" {
  if (!grant || grant <= 0) return "normal";
  const r = available / grant;
  return r < 0.1 ? "red" : r < 0.25 ? "amber" : "normal";
}

/** Structural limits render amber at 90% (FR-DASH-05). */
export function limitTone(used: number, limit: number | null): "normal" | "amber" {
  return limit !== null && limit > 0 && used / limit >= 0.9 ? "amber" : "normal";
}
