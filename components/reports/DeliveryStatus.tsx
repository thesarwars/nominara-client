import type { DeliveryStatus } from "@/lib/api/contract";
import { Icon } from "@/components/ui/Icon";

/** One scheduled-report delivery outcome. Unknown (future) statuses render neutral, never as "failed". */
export function DeliveryStatusLine({ status, recipients }: { status: DeliveryStatus | (string & {}); recipients: number }) {
  switch (status) {
    case "sending":
      return (
        <span role="status" aria-label="Sending" className="inline-flex items-center gap-1 text-fg-2">
          <Icon name="refresh" size={12} className="animate-spin motion-reduce:animate-none" /> Sending…
        </span>
      );
    case "delivered":
      return (
        <span className="inline-flex items-center gap-1 text-ok">
          <Icon name="check" size={12} /> delivered to {recipients}
        </span>
      );
    case "logged":
      return (
        <span className="inline-flex items-center gap-1 text-fg-2">
          <Icon name="info" size={12} /> logged for {recipients} — not emailed yet
        </span>
      );
    case "skipped_cap":
      return (
        <span className="inline-flex items-center gap-1 text-critical">
          <Icon name="alert" size={12} /> skipped — export cap
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1 text-critical">
          <Icon name="alert" size={12} /> failed
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 text-fg-2">
          <Icon name="info" size={12} /> status unknown
        </span>
      );
  }
}

export const SENDING_POLL_MS = 5000;

/** Poll while any delivery is still "sending"; false (stop) once none is. */
export function scheduleRefetchInterval(schedules: { deliveries: { status: string }[] }[] | undefined): number | false {
  return schedules?.some((s) => s.deliveries.some((d) => d.status === "sending")) ? SENDING_POLL_MS : false;
}
