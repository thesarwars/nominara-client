"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { useToasts } from "./toast";

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!toasts.some((t) => t.action?.until)) return;
    const i = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(i);
  }, [toasts]);
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-90 max-w-[calc(100vw-32px)] flex-col gap-2">
      {toasts.map((t) => {
        const actionOpen = t.action && (!t.action.until || now < t.action.until);
        return (
          <div key={t.id} role={t.tone === "critical" ? "alert" : undefined} className={cx("pointer-events-auto rounded-lg border bg-surface p-3 shadow-pop", t.tone === "critical" ? "border-critical-bg" : "border-line")}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-ui font-semibold text-fg">{t.title}</p>
                {t.body && <p className="mt-0.5 text-xs/inherit text-muted">{t.body}</p>}
                {t.href && (
                  <Link href={t.href} className="mt-1 inline-block text-xs/inherit font-medium text-primary-ink hover:underline">
                    View status
                  </Link>
                )}
              </div>
              <div className="flex items-center gap-1">
                {actionOpen && t.action && (
                  <button type="button" onClick={() => (t.action!.run(), dismiss(t.id))} className="rounded-md px-2 py-1 text-xs/inherit font-semibold text-primary-ink hover:bg-primary-soft">
                    {t.action.label}
                    {t.action.until ? ` (${Math.max(0, Math.ceil((t.action.until - now) / 1000))}s)` : ""}
                  </button>
                )}
                <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="rounded-md p-1 text-muted hover:bg-surface-2">
                  <Icon name="x" size={14} />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
