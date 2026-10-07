import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cx } from "./cx";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const VARIANT: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover disabled:bg-line-strong disabled:text-surface",
  secondary: "bg-surface text-fg border border-line hover:bg-surface-2 disabled:text-subtle",
  ghost: "text-fg-2 hover:bg-surface-2 disabled:text-subtle",
  danger: "bg-critical text-on-primary hover:opacity-90 disabled:opacity-50",
};
const SIZE: Record<Size, string> = { sm: "h-8 px-3 text-[13px] gap-1.5", md: "h-10 px-4 text-sm gap-2" };

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }>(function Button(
  { variant = "secondary", size = "md", className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx("inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed", VARIANT[variant], SIZE[size], className)}
      {...rest}
    />
  );
});
