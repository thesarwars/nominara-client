"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useShell } from "@/components/shell/useShell";
import { useWorkspaceDetail } from "@/lib/session";
import { SETTINGS } from "./nav";
import { cx } from "@/components/ui/cx";


/** Settings frame (page-inventory §15): eyebrow, title, one tab row, one panel. */
export function SettingsShell({ section, children }: { section: string; children: ReactNode }) {
  const current = SETTINGS.find((s) => s.key === section);
  const { ws } = useShell();
  const detail = useWorkspaceDetail(ws);
  return (
    <div className="mx-auto w-full max-w-page space-y-5 px-6 py-6">
      <header className="flex flex-col gap-1.5">
        <p className="font-mono text-2xs tracking-widest text-muted uppercase">Settings{detail.data?.detail.name ? ` · ${detail.data.detail.name}` : ""}</p>
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-fg">{current?.label ?? "Settings"}</h1>
        {current && <p className="text-ui text-fg-2">{current.blurb}</p>}
      </header>
      <nav aria-label="Settings" className="flex gap-0.5 overflow-x-auto border-b border-line">
        {SETTINGS.map((s) => (
          <Link
            key={s.key}
            href={`/settings/${s.key}`}
            aria-current={s.key === section ? "page" : undefined}
            className={cx("-mb-px flex h-10 shrink-0 items-center border-b-2 px-3 text-sm whitespace-nowrap", s.key === section ? "border-primary font-semibold text-primary" : "border-transparent font-medium text-fg-2 hover:text-fg")}
          >
            {s.label}
          </Link>
        ))}
      </nav>
      <div className="min-w-0 space-y-4">{children}</div>
    </div>
  );
}

export function Section({ title, subtitle, actions, flush, danger, children }: { title: string; subtitle?: ReactNode; actions?: ReactNode; flush?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <section className={cx("rounded-xl border", danger ? "border-accent-line bg-accent-soft/40" : "border-line bg-surface")}>
      <header className={cx("flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5", danger ? "border-accent-line" : "border-line")}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h3 tabIndex={-1} data-section-heading className={cx("font-mono text-ui font-medium tracking-widest uppercase", danger ? "text-critical" : "text-fg-2")}>{title}</h3>
          {subtitle && <p className="text-xs/inherit text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

export const field = "h-10 w-full rounded-lg border border-line-input bg-surface px-3 text-sm text-fg focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-soft disabled:bg-canvas disabled:text-muted";
