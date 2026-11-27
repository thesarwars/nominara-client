import type { ReactNode } from "react";
import { BrandMark } from "@/components/shell/BrandMark";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

export const STEPS = ["Sign in", "About you", "Workspace", "First project", "First results"] as const;

/** Onboarding frame (page-inventory §2): the navy step rail beside the page, an eyebrow, a large heading and the step body. */
export function OnboardingFrame({ step, title, subtitle, children, wide }: { step: number; title: string; subtitle?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas lg:flex-row">
      <aside className="flex flex-col gap-7 bg-sidebar px-7 py-6 text-sidebar-fg lg:min-h-dvh lg:w-72 lg:shrink-0 lg:py-7">
        <BrandMark onDark />
        <ol className="hidden flex-col gap-1 lg:flex" aria-label="Onboarding progress">
          {STEPS.map((s, i) => (
            <li key={s} className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5", i === step && "bg-sidebar-hover")}>
              <span
                aria-current={i === step ? "step" : undefined}
                className={cx(
                  "grid size-6 shrink-0 place-items-center rounded-full border-[1.5px] text-2xs font-bold",
                  i < step ? "border-sidebar-fg bg-sidebar-fg text-sidebar" : i === step ? "border-sidebar-fg text-sidebar-fg" : "border-sidebar-active text-sidebar-muted",
                )}
              >
                {i < step ? <Icon name="check" size={11} /> : i + 1}
              </span>
              <span className={cx("text-ui font-semibold", i === step ? "text-on-primary" : i < step ? "text-sidebar-fg" : "text-sidebar-muted")}>{s}</span>
            </li>
          ))}
        </ol>
      </aside>
      <main className="flex min-w-0 flex-1 justify-center px-4 py-10 pb-16 sm:px-10 lg:py-12">
        <div className={cx("w-full", wide ? "max-w-3xl" : "max-w-xl")}>
          <header className="flex flex-col gap-2">
            <p className="font-mono text-2xs tracking-widest text-muted uppercase">
              Step {step + 1} of {STEPS.length}
            </p>
            <h1 className="text-3xl leading-tight font-semibold tracking-tight text-fg">{title}</h1>
            {subtitle && <p className="text-sm text-fg-2">{subtitle}</p>}
          </header>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** `live`: the hint line is announced politely when its text changes (a status that shares the hint's one line instead of adding another). */
export function Field({ label, hint, htmlFor, live, children }: { label: string; hint?: ReactNode; htmlFor?: string; live?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-ui font-medium text-fg-2">
        {label}
      </label>
      {children}
      {hint && (
        <p className="text-xs/inherit text-muted" aria-live={live ? "polite" : undefined}>
          {hint}
        </p>
      )}
    </div>
  );
}

export const inputCls =
  "h-11 w-full rounded-lg border border-line-input bg-surface px-3 text-sm text-fg outline-none placeholder:text-subtle focus:border-primary focus:ring-2 focus:ring-primary-soft disabled:bg-surface-2";

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-ui text-critical">
      <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
