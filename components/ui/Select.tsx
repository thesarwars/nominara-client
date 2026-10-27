import type { SelectHTMLAttributes } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

type Size = "sm" | "md" | "xs";

const SIZE: Record<Size, string> = {
  xs: "h-6 pl-1.5 pr-6 text-2xs",
  sm: "h-8 pl-3 pr-8 text-xs/inherit",
  md: "h-10 pl-3 pr-9 text-sm",
};

/**
 * Native select (keyboard and screen-reader behaviour for free) with our own chevron, so the
 * arrow sits inside consistent right padding instead of hugging the border.
 */
export function Select({ size = "sm", bare = false, className, children, ...rest }: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & { size?: Size; bare?: boolean }) {
  return (
    <span className={cx("relative inline-flex items-center", className)}>
      <select
        className={cx(
          "w-full cursor-pointer appearance-none rounded-md text-fg-2 outline-none disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-subtle",
          bare ? "border-0 bg-transparent text-muted [text-align-last:right] hover:text-fg" : "border border-line bg-surface hover:border-line-strong focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary-soft",
          SIZE[size],
        )}
        {...rest}
      >
        {children}
      </select>
      <Icon name="chevronDown" size={size === "md" ? 16 : size === "xs" ? 11 : 14} className={cx("pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted", size === "xs" ? "right-1" : "right-2.5")} />
    </span>
  );
}
