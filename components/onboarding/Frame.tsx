import type { ReactNode } from "react";
import { BrandMark } from "@/components/shell/BrandMark";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

export const STEPS = ["Account", "About you", "Workspace", "Project", "First results"] as const;

/** Onboarding frame with the five-step indicator (page-inventory §2). */
export function OnboardingFrame({ step, title, subtitle, children, wide }: { step: number; title: string; subtitle?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="flex items-center justify-between gap-4 px-6 py-5">
        <BrandMark />
        <ol className="hidden items-center gap-2 md:flex" aria-label="Onboarding progress">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2 text-xs/inherit">
              <span
                aria-current={i === step ? "step" : undefined}
                className={cx(
                  "grid size-5 place-items-center rounded-full text-2xs font-semibold",
                  i < step ? "bg-primary text-on-primary" : i === step ? "bg-primary-soft text-primary-ink ring-1 ring-primary" : "bg-surface-2 text-subtle",
                )}
              >
                {i < step ? <Icon name="check" size={11} /> : i + 1}
              </span>
              <span className={i === step ? "font-medium text-fg" : "text-muted"}>{s}</span>
              {i < STEPS.length - 1 && <span aria-hidden className="h-px w-5 bg-line" />}
            </li>
          ))}
        </ol>
        <span className="text-xs/inherit text-muted md:hidden">
          Step {step + 1} of {STEPS.length}
        </span>
      </header>
      <main className={cx("mx-auto px-4 pt-6 pb-16", wide ? "max-w-3xl" : "max-w-115")}>
        <h1 className="text-2xl font-semibold tracking-tight text-fg">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
        <div className="mt-6">{children}</div>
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
  "h-10 w-full rounded-md border border-line-input bg-surface px-3 text-sm text-fg outline-none placeholder:text-subtle focus:border-primary focus:ring-2 focus:ring-primary-soft disabled:bg-surface-2";

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-ui text-critical">
      <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
