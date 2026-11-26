import Link from "next/link";
import type { GeoDigest } from "@/lib/api/contract";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton } from "@/components/ui/States";

/**
 * Top Three Levers (FR-OVW-04): the highest-impact findings across every GEO analysis with data,
 * in plain language, each linking to its analysis and to a task. Never more than three; below its
 * evidence minimum the panel says what it needs instead of rendering a weak signal.
 */
export function TopLevers({ digest, loading, error, onRetry, base }: { digest: GeoDigest | undefined; loading: boolean; error: string | null; onRetry: () => void; base: string }) {
  return (
    <section id="levers" aria-labelledby="lev-h" className="overflow-hidden rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-3">
        <h2 id="lev-h" className="font-mono text-2xs tracking-widest text-fg-2 uppercase">
          Top three levers
        </h2>
        <p className="text-xs text-muted">From GEO Insights</p>
        <Link href={`${base}/geo`} className="ml-auto inline-flex h-8 items-center gap-1 text-ui font-semibold text-primary-ink hover:underline">
          Full analysis <Icon name="arrowRight" size={12} />
        </Link>
      </header>
      <div className="px-5 py-2">
        {loading ? (
          <Skeleton className="h-28 w-full" />
        ) : error ? (
          <ErrorState message={error} onRetry={onRetry} />
        ) : !digest?.sufficient ? (
          <p className="flex gap-2 rounded-md bg-surface-2 px-3 py-3 text-ui text-fg-2">
            <Icon name="info" size={14} className="mt-0.5 shrink-0" />
            {digest?.needs ?? "Not enough evidence yet."}
          </p>
        ) : (
          <ol className="divide-y divide-line">
            {digest.levers.slice(0, 3).map((l) => (
              <li key={l.rank} className="flex flex-wrap items-center gap-3.5 py-3.5">
                <span className="tnum grid size-7 shrink-0 place-items-center rounded-full bg-accent font-mono text-ui font-bold text-on-primary">{l.rank}</span>
                <p className="min-w-0 flex-1 text-ui text-fg">{l.headline}</p>
                <Link href={`${base}/${l.analysis_href}`} className="inline-flex h-6 items-center font-mono text-xs/inherit text-muted hover:text-fg">
                  {l.analysis}
                </Link>
                {l.task && (
                  <Link href={`${base}/${l.task.href}`} className="inline-flex h-8 items-center gap-1 rounded-md border border-line-strong bg-surface px-3 text-ui font-semibold whitespace-nowrap text-fg hover:bg-surface-2">
                    {l.task.label} <Icon name="arrowRight" size={12} />
                  </Link>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
