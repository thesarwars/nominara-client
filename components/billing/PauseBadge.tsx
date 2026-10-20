import { pauseLabel } from "@/lib/billing/plan-change";
import { Badge } from "@/components/ui/Badge";

const DOWNGRADE_PAUSE_TITLE = "Paused when your plan changed to one with lower limits. Its data is kept, and it resumes automatically if you upgrade.";

/** STORY-077 AC5: a downgrade pause is told apart from a person's pause. Renders nothing for a row that is not paused. */
export function PauseBadge({ status, paused_by_downgrade_at }: { status: string; paused_by_downgrade_at?: string | null }) {
  const label = pauseLabel({ status, paused_by_downgrade_at });
  if (label === null) return null;
  return label === "paused by plan change" ? (
    <Badge tone="warn" title={DOWNGRADE_PAUSE_TITLE}>
      {label}
    </Badge>
  ) : (
    <Badge>{label}</Badge>
  );
}
