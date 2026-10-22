import type { ReactNode } from "react";
import { cx } from "./cx";

export type Tone = "neutral" | "primary" | "info" | "ok" | "warn" | "critical";

const TONE: Record<Tone, string> = {
  neutral: "bg-surface-2 text-fg-2 border-line",
  primary: "bg-primary-soft text-primary-ink border-primary-soft",
  info: "bg-accent-soft text-accent border-accent-line",
  ok: "bg-ok-bg text-ok border-ok-bg",
  warn: "bg-warn-bg text-warn border-warn-bg",
  critical: "bg-critical-bg text-critical border-critical-bg",
};

export function Badge({ tone = "neutral", children, className, title, describedBy }: { tone?: Tone; children: ReactNode; className?: string; title?: string; describedBy?: string }) {
  return <span title={title} aria-describedby={describedBy} className={cx("inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[11px] font-medium", TONE[tone], className)}>{children}</span>;
}
