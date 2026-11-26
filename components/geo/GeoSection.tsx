"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { GeoAnalysis } from "@/lib/api/pending";
import type { GeoAnalysisSummary, GeoSlug } from "@/lib/api/contract";
import { getGeoDigest } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/errors";
import { getGeoAnalysis } from "@/lib/api/geo";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { ent } from "@/lib/session";
import { useProject } from "@/components/project/useProject";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { AlignmentWorkbench } from "./AlignmentWorkbench";
import { DivergencePanel, EntityPanel, SentimentPanel, StructurePanel, TopicsPanel } from "./Analyses";
import { GeoActions } from "./GeoActions";

const TABS: { slug: GeoSlug; label: string }[] = [
  { slug: "alignment", label: "Alignment" },
  { slug: "entity", label: "Entity" },
  { slug: "structure", label: "Structure" },
  { slug: "divergence", label: "Divergence" },
  { slug: "topics", label: "Topics" },
  { slug: "sentiment", label: "Sentiment" },
  { slug: "freshness", label: "Freshness" },
];

function score(s: GeoAnalysisSummary): string | null {
  if (s.score === null) return null;
  if (s.slug === "entity") return `${Math.round(s.score)} / 100`;
  return s.score.toFixed(s.slug === "alignment" ? 3 : 2);
}

function evidenceLine(s: GeoAnalysisSummary) {
  const parts = [s.evidence.passages !== null ? `${s.evidence.passages} cited passages` : null, `${fmtInt(s.evidence.cells)} answers`, `${s.evidence.window_days} days`].filter(Boolean);
  return `Evidence: ${parts.join(" · ")}`;
}

function StatusBadge({ s }: { s: GeoAnalysisSummary }) {
  if (s.status === "ready") return null;
  const map = { low_confidence: ["warn", "Low confidence"], insufficient: ["neutral", "Not enough evidence"], post_launch: ["info", "After launch"] } as const;
  const [tone, text] = map[s.status];
  return <Badge tone={tone}>{text}</Badge>;
}

/** Below its minimum an analysis says what it needs instead of rendering a weak signal (FR-GEO-UI-02). */
function Withheld({ s }: { s: GeoAnalysisSummary }) {
  return (
    <p className="flex gap-2 rounded-md bg-surface-2 px-3 py-3 text-ui text-fg-2">
      <Icon name="info" size={14} className="mt-0.5" />
      {s.status === "ready" || s.status === "low_confidence" ? (
        <span>The summary above stands, but this analysis&apos;s detail was not served in a form this page can show, so none is drawn.</span>
      ) : (
        <span>
          {s.status === "post_launch" ? "Built, and switched on after launch. " : "Not enough evidence to report this yet. "}
          It needs {s.minimum.charAt(0).toLowerCase() + s.minimum.slice(1)} This project has {fmtInt(s.evidence.cells)} answers
          {s.evidence.passages !== null ? ` and ${s.evidence.passages} cited passages` : ""}.
        </span>
      )}
    </p>
  );
}

function SummaryCard({ s, base, promoted = false }: { s: GeoAnalysisSummary; base: string; promoted?: boolean }) {
  const sc = score(s);
  return (
    <Link
      href={`${base}/geo?analysis=${s.slug}`}
      className={cx("group flex flex-col rounded-lg border bg-surface p-4 transition-colors hover:border-line-strong", promoted ? "border-primary-soft ring-1 ring-primary-soft" : "border-line")}
    >
      <div className="flex items-center gap-2">
        <span className="tnum rounded bg-surface-2 px-1.5 py-0.5 text-2xs font-semibold text-fg-2">{s.code}</span>
        <span className="text-xs/inherit font-semibold tracking-wide text-fg uppercase">{s.title}</span>
        {promoted && <Badge tone="primary">highest lever</Badge>}
        <span className="ml-auto">
          <StatusBadge s={s} />
        </span>
      </div>
      {s.status === "insufficient" || s.status === "post_launch" ? (
        <p className="mt-2 text-ui text-muted">Needs {s.minimum.charAt(0).toLowerCase() + s.minimum.slice(1)}</p>
      ) : (
        <>
          {sc && <p className="tnum mt-2 text-2xl font-semibold text-fg">{sc}</p>}
          <p className={cx("mt-1 text-fg", promoted ? "text-title" : "text-ui")}>{s.headline}</p>
        </>
      )}
      <div className="mt-auto flex items-center justify-between pt-3 text-xs/inherit text-muted">
        <span>{evidenceLine(s)}</span>
        <span className="inline-flex items-center gap-1 font-medium text-primary-ink group-hover:underline">
          {s.verdict === "no_action" ? "No action needed" : "Open"} <Icon name="arrowRight" size={12} />
        </span>
      </div>
    </Link>
  );
}

/**
 * GEO Insights — /p/{project}/geo (page-inventory §9, D6): why engines behave this way, and which
 * lever moves them. Every analysis is 0 credits (FR-GEO-03), states its evidence, and ends in a task
 * or "no action needed".
 */
export function GeoSection() {
  const search = useSearchParams();
  const { slug, project, ws } = useProject();
  const pid = project?.id ?? "";
  const base = `/p/${slug}`;
  const enabled = !!ws && !!project;
  const active = (TABS.find((t) => t.slug === search.get("analysis"))?.slug ?? null) as GeoSlug | null;
  const digest = useQuery({ queryKey: qk.geo(ws ?? "", pid), queryFn: async () => unwrap(await getGeoDigest(pid)), enabled });
  const detail = useQuery({ queryKey: qk.geoAnalysis(ws ?? "", pid, active ?? ""), queryFn: async () => unwrap(await getGeoAnalysis(pid, active!)), enabled: enabled && !!active });

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;
  const analyses = digest.data?.analyses ?? [];
  const byStatus = new Map(analyses.map((a) => [a.slug, a]));
  const promoted = [...analyses].filter((a) => a.lever_rank !== null && a.status !== "insufficient").sort((a, b) => a.lever_rank! - b.lever_rank!)[0];

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-labelledby="geo-h" className="rounded-lg border border-line bg-surface">
        <header className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <div>
            <h1 id="geo-h" className="text-ui font-semibold tracking-wide text-fg uppercase">
              Advanced GEO insights
            </h1>
            <p className="text-xs text-muted">Why engines answer the way they do, and which lever moves them · 0 credits</p>
          </div>
          {digest.data?.evidence && (
            <p className="tnum ml-auto text-xs/inherit text-fg-2">
              Evidence base: {digest.data.evidence.passages} cited passages · {fmtInt(digest.data.evidence.cells)} answers
            </p>
          )}
        </header>
        <nav aria-label="Analyses" className="mt-3 flex gap-1 overflow-x-auto border-t border-line px-3 py-2">
          <Link href={`${base}/geo`} aria-current={active === null ? "page" : undefined} className={cx("inline-flex h-8 items-center rounded-md px-3 text-ui font-medium whitespace-nowrap", active === null ? "bg-primary-soft text-primary-ink" : "text-fg-2 hover:bg-surface-2")}>
            Digest
          </Link>
          {TABS.map((t) => {
            const s = byStatus.get(t.slug);
            const off = s && (s.status === "insufficient" || s.status === "post_launch");
            return (
              <Link
                key={t.slug}
                href={`${base}/geo?analysis=${t.slug}`}
                aria-current={active === t.slug ? "page" : undefined}
                className={cx("inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-ui font-medium whitespace-nowrap", active === t.slug ? "bg-primary-soft text-primary-ink" : off ? "text-subtle hover:bg-surface-2" : "text-fg-2 hover:bg-surface-2")}
              >
                {t.label}
                {off && <span className="size-1.5 rounded-full bg-line-strong" aria-label="not enough evidence" />}
              </Link>
            );
          })}
        </nav>
      </section>

      {digest.isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : digest.isError ? (
        <ErrorState message={digest.error.message} onRetry={() => digest.refetch()} />
      ) : !active ? (
        analyses.length === 0 ? (
          <p className="flex gap-2 rounded-lg border border-line bg-surface px-4 py-4 text-ui text-fg-2">
            <Icon name="info" size={14} className="mt-0.5" /> {digest.data?.needs ?? "Not enough evidence yet."}
          </p>
        ) : (
          <div className="space-y-4">
            {promoted && <SummaryCard s={promoted} base={base} promoted />}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {analyses
                .filter((a) => a.slug !== promoted?.slug)
                .map((a) => (
                  <SummaryCard key={a.slug} s={a} base={base} />
                ))}
            </div>
          </div>
        )
      ) : detail.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : detail.isError ? (
        <ErrorState message={detail.error.message} onRetry={() => detail.refetch()} />
      ) : detail.data ? (
        <Detail a={detail.data} pid={pid} ws={ws} base={base} />
      ) : null}
    </div>
  );
}

function Detail({ a, pid, ws, base }: { a: GeoAnalysis; pid: string; ws: string; base: string }) {
  const { ents } = useShell();
  const optimizer = ent(ents.data, "optimizer.enabled");
  const s = a.summary;
  const d = a.detail;
  const withheld = s.status === "insufficient" || s.status === "post_launch";
  return (
    <section aria-labelledby="geo-detail-h" className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <span className="tnum rounded bg-surface-2 px-1.5 py-0.5 text-2xs font-semibold text-fg-2">{s.code}</span>
        <h2 id="geo-detail-h" className="text-ui font-semibold tracking-wide text-fg uppercase">
          {s.title}
        </h2>
        <StatusBadge s={s} />
        {score(s) && <span className="tnum text-lg font-semibold text-fg">{score(s)}</span>}
        <span className="ml-auto text-xs/inherit text-muted">{evidenceLine(s)}</span>
      </header>
      <div className="space-y-5 p-4">
        {s.headline && !withheld && <p className="text-title text-fg">{s.headline}</p>}
        {withheld || !d ? (
          <Withheld s={s} />
        ) : d.slug === "alignment" ? (
          <AlignmentWorkbench projectId={pid} ws={ws} optimizerEnabled={optimizer !== false} />
        ) : d.slug === "entity" ? (
          <EntityPanel d={d} />
        ) : d.slug === "structure" ? (
          <StructurePanel d={d} />
        ) : d.slug === "divergence" ? (
          <DivergencePanel d={d} base={base} />
        ) : d.slug === "topics" ? (
          <TopicsPanel d={d} />
        ) : d.slug === "sentiment" ? (
          <SentimentPanel d={d} />
        ) : null}
        {!withheld && (
          <div className="border-t border-line pt-4">
            <GeoActions summary={s} actions={a.actions} projectId={pid} ws={ws} base={base} />
          </div>
        )}
        <p className="text-2xs text-muted">Minimum to report: {s.minimum}</p>
      </div>
    </section>
  );
}
