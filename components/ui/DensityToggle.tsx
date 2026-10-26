"use client";

import { useDensity, type Density, type DensitySurface } from "@/lib/design/density";
import { useWorkspaceStore } from "@/lib/stores/useWorkspaceStore";
import { cx } from "./cx";

const MODES: Density[] = ["compact", "comfortable"];

/** Two density modes, persisted per user. The active mode is stated with aria-pressed and a bold label, not colour alone. */
export function DensityToggle({ surface, className }: { surface: DensitySurface; className?: string }) {
  const active = useDensity(surface);
  const setDensity = useWorkspaceStore((s) => s.setDensity);
  return (
    <div role="group" aria-label="Row density" className={cx("inline-flex rounded-md border border-line bg-surface p-0.5 text-[12px]", className)}>
      {MODES.map((m) => (
        <button key={m} type="button" aria-pressed={active === m} onClick={() => setDensity(m)} className={cx("rounded px-2 py-1 capitalize", active === m ? "bg-surface-2 font-semibold text-fg" : "text-fg-2")}>
          {m}
        </button>
      ))}
    </div>
  );
}
