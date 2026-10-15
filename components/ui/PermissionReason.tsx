import type { Can } from "@/lib/permissions/can";

/**
 * The visible reason under a control that is disabled by the permission matrix. Pair it with
 * `aria-describedby={id}` on the control so a screen reader hears why it is disabled (NFR-UI-10).
 * Renders nothing when the control is allowed, or while the role is still loading.
 */
export function PermissionReason({ id, can, className = "" }: { id: string; can: Can; className?: string }) {
  if (can.allowed || !can.reason) return null;
  return (
    <span id={id} data-permission-reason className={`text-[11px] text-muted ${className}`}>
      {can.reason}
    </span>
  );
}

/** `aria-describedby` for a control, only when its reason is on screen. */
export const reasonId = (can: Can, id: string): string | undefined => (!can.allowed && can.reason ? id : undefined);
