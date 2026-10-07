import Link from "next/link";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { fmtInt } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";

/**
 * The six tools with their cost ON the tile — including those that cost nothing, which say "free",
 * never blank (FR-DASH-08). Tools never touch scheduled tracking (FR-CRD-23).
 */
export function ToolsStrip({ available }: { available: number | null }) {
  return (
    <section aria-labelledby="tools-h" className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
        <div className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-md border border-line bg-surface-2 text-fg-2">
            <Icon name="tools" size={15} />
          </span>
          <div>
            <h2 id="tools-h" className="text-[13px] font-semibold text-fg">
              Tools
            </h2>
            <p className="text-xs text-muted">Never touches your scheduled tracking{available !== null ? ` · ${fmtInt(available)} credits available` : ""}</p>
          </div>
        </div>
        <Link href="/tools" className="inline-flex items-center gap-1 text-[12px] font-medium text-primary-ink hover:underline">
          All tools <Icon name="arrowRight" size={12} />
        </Link>
      </header>
      <ul className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {TOOL_SCHEDULE.map((t) => (
          <li key={t.key}>
            <Link href={t.href} className="flex h-full flex-col gap-1 rounded-md border border-line p-3 hover:border-line-strong hover:bg-surface-2">
              <span className="text-[13px] font-medium text-fg">{t.name}</span>
              {t.parts.map((p, i) => (
                <span key={i} className="tnum block text-[12px] text-muted">
                  {p.scope ? `${p.scope}: ` : ""}
                  {priceLabel(p.credits)}
                  {p.unit && p.credits > 0 ? ` per ${p.unit}` : ""}
                </span>
              ))}
            </Link>
          </li>
        ))}
      </ul>
      <p className="sr-only">{METRIC_COPY.tools_not_tracked}</p>
    </section>
  );
}
