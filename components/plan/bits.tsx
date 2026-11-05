import type { Severity, Task } from "@/lib/api/pending";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

const STATUS: Record<Task["status"], { label: string; icon: "clock" | "check" | "ban" | "search" | null; cls: string }> = {
  todo: { label: "To do", icon: null, cls: "text-fg-2" },
  in_progress: { label: "In progress", icon: "clock", cls: "text-info" },
  in_review: { label: "In review", icon: "search", cls: "text-fg-2" },
  done: { label: "Done", icon: "check", cls: "text-ok" },
  dismissed: { label: "Dismissed", icon: "ban", cls: "text-muted" },
};

/** The five statuses (FR-AP-UI-01; in_review is owner decision 30), each with an icon and a word, never colour alone. */
export function StatusChip({ status }: { status: Task["status"] }) {
  const s = STATUS[status];
  return (
    <span className={cx("inline-flex items-center gap-1 text-xs/inherit font-medium", s.cls)}>
      {s.icon ? <Icon name={s.icon} size={12} /> : <span className="size-2.5 rounded-sm border border-line-strong" aria-hidden />}
      {s.label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity | null }) {
  if (severity === null) return <Badge tone="neutral">UNRATED</Badge>;
  return <Badge tone={severity === "critical" ? "critical" : severity === "high" ? "warn" : "neutral"}>{severity.toUpperCase()}</Badge>;
}
