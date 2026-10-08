import type { ReactNode } from "react";
import { Button } from "./Button";
import { cx } from "./cx";
import { Icon } from "./Icon";

/** Skeletons mirror final layout dimensions to keep CLS in budget (ui-ux §6). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-md bg-surface-2", className)} />;
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <p className="text-sm font-semibold text-fg">{title}</p>
      {body && <p className="max-w-md text-[13px] text-muted">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Error state with retry (NFR-UI-05) — never a blank panel. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-6 py-8 text-center">
      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-critical">
        <Icon name="alert" size={14} /> Couldn’t load this
      </span>
      <p className="max-w-md text-[13px] text-muted">{message}</p>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          <Icon name="refresh" size={14} /> Retry
        </Button>
      )}
    </div>
  );
}

/** A route the API does not serve yet (lib/api/availability.ts). Neither an error nor an empty result: nothing was asked, nothing is shown in its place. */
export function NotAvailableYet({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="status" className={cx("inline-flex items-center gap-1.5 text-[12px] text-muted", className)}>
      <Icon name="info" size={13} /> {children}
    </p>
  );
}

/** Partial-data banner (NFR-UI-05). */
export function PartialBanner({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-md border border-warn-bg bg-warn-bg px-3 py-2 text-[13px] text-warn">
      <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
