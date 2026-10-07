import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

/** Card with the ZeroRank header: icon tile, title, muted subtitle, actions on the right. */
export function Card({
  title,
  subtitle,
  icon,
  actions,
  children,
  className,
  id,
  bodyClassName,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: IconName;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  id?: string;
  bodyClassName?: string;
}) {
  return (
    <section id={id} className={cx("rounded-lg border border-line bg-surface", className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-4 pt-4">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <span className="grid size-8 shrink-0 place-items-center rounded-md border border-line bg-surface-2 text-fg-2">
                <Icon name={icon} size={15} />
              </span>
            )}
            <div className="min-w-0">
              {title && <h2 className="text-[13px] font-semibold text-fg">{title}</h2>}
              {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}
