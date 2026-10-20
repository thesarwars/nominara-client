import { useId } from "react";
import { pauseLabel, pausedByDowngrade } from "@/lib/billing/plan-change";
import { PLAN_CHANGE_COPY as COPY } from "@/lib/copy/metrics";
import { Badge } from "@/components/ui/Badge";

/**
 * STORY-077 AC5: a downgrade pause is told apart from a person's pause. Renders nothing for a row that is not paused.
 * The explanation is the badge's accessible DESCRIPTION (aria-describedby), not only a tooltip: keyboard, touch and
 * screen-reader users never see a `title`.
 */
export function PauseBadge({ status, paused_by_downgrade_at }: { status: string; paused_by_downgrade_at?: string | null }) {
  const id = useId();
  const label = pauseLabel({ status, paused_by_downgrade_at });
  if (label === null) return null;
  if (!pausedByDowngrade({ status, paused_by_downgrade_at })) return <Badge>{label}</Badge>;
  return (
    <>
      <Badge tone="warn" title={COPY.pausedByPlanExplain} describedBy={id}>
        {label}
      </Badge>
      <span id={id} className="sr-only">
        {COPY.pausedByPlanExplain}
      </span>
    </>
  );
}
