"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { SETTINGS } from "./nav";
import { cx } from "@/components/ui/cx";


/** Settings frame (page-inventory §15): one nav, one panel. */
export function SettingsShell({ section, children }: { section: string; children: ReactNode }) {
  const current = SETTINGS.find((s) => s.key === section);
  return (
    <div className="mx-auto grid w-full max-w-[1400px] gap-6 px-6 py-6 lg:grid-cols-[220px_1fr]">
      <nav aria-label="Settings" className="space-y-0.5">
        <h1 className="mb-2 px-2 text-xl font-semibold tracking-tight text-fg">Settings</h1>
        {SETTINGS.map((s) => (
          <Link key={s.key} href={`/settings/${s.key}`} aria-current={s.key === section ? "page" : undefined} className={cx("flex h-9 items-center gap-2 rounded-md px-2 text-[13px] font-medium", s.key === section ? "bg-primary-soft text-primary-ink" : "text-fg-2 hover:bg-surface-2")}>
            <Icon name={s.icon} size={14} /> {s.label}
          </Link>
        ))}
      </nav>
      <div className="min-w-0 space-y-4">
        {current && (
          <header>
            <h2 className="text-[17px] font-semibold text-fg">{current.label}</h2>
            <p className="text-[13px] text-muted">{current.blurb}</p>
          </header>
        )}
        {children}
      </div>
    </div>
  );
}

export function Section({ title, subtitle, actions, children }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h3 tabIndex={-1} data-section-heading className="text-[13px] font-semibold text-fg">{title}</h3>
          {subtitle && <p className="text-[12px] text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

export const field = "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] text-fg focus:border-primary focus:outline-none disabled:bg-surface-2 disabled:text-muted";
