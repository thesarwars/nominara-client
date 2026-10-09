import type { Problem, UndoRefusal } from "@/lib/api/contract";
import { RUN_COPY } from "@/lib/copy/metrics";

/** A scan that cannot start for a reason credits do not fix. Never routed to a purchase step. */
export interface ScanBlock {
  kind: "not_capturable" | "no_capturable_scope" | "price_not_agreed" | "precondition_unknown";
  message: string;
}

export const NOT_CAPTURABLE: ScanBlock = { kind: "not_capturable", message: RUN_COPY.not_capturable };

/** 422 precondition_unmet → its own copy by `details.reason`; any other problem is not a block. */
export function scanBlockFromProblem(p: Problem): ScanBlock | null {
  if (p.code !== "precondition_unmet") return null;
  const reason = p.details?.reason;
  if (reason === "no_capturable_scope") return { kind: reason, message: RUN_COPY.no_capturable_scope };
  if (reason === "price_not_agreed") return { kind: reason, message: RUN_COPY.price_not_agreed };
  return { kind: "precondition_unknown", message: RUN_COPY.precondition_unknown };
}

const UNDO_REFUSAL: Record<UndoRefusal, string> = {
  action_was_confirmed: RUN_COPY.undo_action_was_confirmed,
  work_started: RUN_COPY.undo_work_started,
  window_closed: RUN_COPY.undo_window_closed,
};

export function undoRefusalMessage(r: UndoRefusal): string {
  return UNDO_REFUSAL[r];
}
