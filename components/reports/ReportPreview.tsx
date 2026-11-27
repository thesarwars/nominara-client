"use client";

import type { CSSProperties, ReactNode } from "react";
import type { GrowthMap, Scorecards } from "@/lib/api/contract";
import type { AuxAudit } from "@/lib/api/contract";
import type { Task } from "@/lib/api/pending";
import type { AgencyTheme, MethodologyFooter, ReportSection, SourceIndex } from "@/lib/api/contract";
import { MethodologyFooterView } from "./MethodologyFooterView";
import { BLEND_WITHHELD_COPY, REPORT_LOW_CONFIDENCE_COPY, REPORT_PREVIEW_COPY } from "@/lib/copy/metrics";
import { DASH, fmtPct, fmtScore } from "@/lib/format";
import { BlendedInline, blendOfScorecards, ConfidenceTag } from "@/components/metrics";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";
import { portalLogoSrc } from "@/lib/theme/assets";

export const SECTION_LABEL: Record<ReportSection, string> = { overview: "Visibility overview", growth_map: "Growth Map", matrix: "Prompt matrix", competitors: "Competitors", sources: "Sources", tasks: "Action plan", aux: "AUX health", attribution: "Attribution" };

const letter = (i: number) => `Competitor ${String.fromCharCode(65 + i)}`;

function H({ children }: { children: string }) {
  return (
    <h3 className="mb-1.5 font-mono text-2xs font-semibold tracking-widest uppercase" style={{ color: "var(--rp-primary)" }}>
      {children}
    </h3>
  );
}

/** What the parent knows about a section's read: still loading, or failed (with the retry). Anything else with no data is "no data". */
export type SectionLoad = "loading" | { failed: () => void };

/**
 * One selected section, in exactly one of four states (NFR-UI-05): loading (a skeleton), failed (a message and a retry), empty (an explicit "No data" and the
 * next action) or ready (the children). A selected section is never rendered as nothing, and a failed read is never called "no data".
 */
function Block({ id, load, empty, children }: { id: ReportSection; load?: SectionLoad; empty: string | null; children: ReactNode }) {
  const label = SECTION_LABEL[id];
  const state = load === "loading" ? "loading" : load ? "error" : empty !== null ? "empty" : "ready";
  return (
    <section data-section={id} data-section-state={state} className="border-t border-line pt-3">
      <H>{label}</H>
      {state === "loading" ? (
        <Skeleton className="h-12 w-full" />
      ) : state === "error" ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 opacity-90">
          <Icon name="alert" size={12} /> {REPORT_PREVIEW_COPY.failed(label)}
          <Button size="sm" onClick={(load as { failed: () => void }).failed}>
            <Icon name="refresh" size={12} /> Retry
          </Button>
        </p>
      ) : state === "empty" ? (
        <p role="status" className="opacity-70">
          {empty} {REPORT_PREVIEW_COPY.unselect}
        </p>
      ) : (
        children
      )}
    </section>
  );
}

/** Below 30 answers the figure says so, with its n, and that it carries no trend and the export says so too. At medium or high confidence nothing is added. */
function LowConfidence({ confidence, n }: { confidence: "low" | "medium" | "high"; n: number }) {
  if (confidence !== "low") return null;
  return (
    <p className="mt-0.5 text-2xs" data-confidence="low">
      <ConfidenceTag confidence={confidence} n={n} />
      <span className="ml-2 opacity-80">{REPORT_LOW_CONFIDENCE_COPY}</span>
    </p>
  );
}

/**
 * The live themed preview (FR-RP-UI-01): the selected sections rendered with the agency theme, and
 * the server's methodology footer at the bottom — which no theme or section choice can remove.
 */
export function ReportPreview({
  projectName,
  timeframe,
  sections,
  hideCompetitors,
  theme,
  footer,
  sc,
  gm,
  tasks,
  sources,
  audit,
  competitors,
  load,
  tz,
}: {
  projectName: string;
  timeframe: string;
  sections: ReportSection[];
  hideCompetitors: boolean;
  theme: AgencyTheme | null;
  /** undefined = loading, null = unavailable (said out loud). */
  footer: MethodologyFooter | null | undefined;
  sc: Scorecards | undefined;
  gm: GrowthMap | undefined;
  tasks: Task[] | undefined;
  sources: SourceIndex | undefined;
  audit: AuxAudit | null | undefined;
  competitors: string[];
  /** Per section: still loading, or failed with its retry. A section with no data and no entry here is "no data". */
  load?: Partial<Record<ReportSection, SectionLoad>>;
  tz: string;
}) {
  const style = { "--rp-primary": theme?.color_primary ?? "var(--n-primary)", "--rp-accent": theme?.color_accent ?? "var(--n-accent)", background: theme?.color_bg ?? "var(--n-surface)", color: theme?.color_fg ?? "var(--n-fg)" } as CSSProperties;
  const has = (s: ReportSection) => sections.includes(s);
  const openTasks = (tasks ?? []).filter((t) => t.status === "todo" || t.status === "in_progress" || t.status === "in_review");
  return (
    <div className="mx-auto w-full max-w-xl overflow-hidden rounded shadow-md" style={style} aria-label="Report preview">
      <div className="h-1.5" style={{ background: "var(--rp-primary)" }} />
      <div className="space-y-5 p-6 text-xs/inherit">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-2xs tracking-wide uppercase opacity-60">{theme?.name ?? "Report"}</p>
            <h2 className="text-2xl/tight font-medium tracking-tight">{projectName} — AI visibility</h2>
            <p className="opacity-70">Last {timeframe}</p>
          </div>
          {portalLogoSrc(theme?.logo_url) && <img src={portalLogoSrc(theme?.logo_url)!} alt="" className="h-8" />}
        </header>

        {sections.length === 0 && <p className="opacity-60">Pick at least one section.</p>}

        {has("overview") && (
          <Block id="overview" load={load?.overview} empty={sc ? null : REPORT_PREVIEW_COPY.empty.overview}>
            {sc && (
              <>
                <p>
                  {(() => {
                    const b = blendOfScorecards(sc);
                    return b.engines ? <BlendedInline className="text-2xl" score={b.score} engines={b.engines} /> : b.score === null ? <span className="tnum text-2xl font-semibold">{DASH}</span> : <span className="text-sm opacity-70" data-blend-withheld="none">{BLEND_WITHHELD_COPY.none}</span>;
                  })()}{" "}
                  <span className="opacity-70">blended Visibility Score</span>
                </p>
                <LowConfidence confidence={sc.blended.confidence} n={sc.blended.measured_cells} />
              </>
            )}
          </Block>
        )}

        {has("growth_map") && (
          <Block id="growth_map" load={load?.growth_map} empty={gm ? null : REPORT_PREVIEW_COPY.empty.growth_map}>
            {gm && (
              <p className="tnum">
                {fmtScore(gm.summary.visibility_start)} → {fmtScore(gm.summary.visibility_end)}{" "}
                <span className="opacity-70">over the window · {gm.milestones.length} milestone{gm.milestones.length === 1 ? "" : "s"} pinned</span>
              </p>
            )}
          </Block>
        )}

        {has("matrix") && (
          <Block id="matrix" load={load?.matrix} empty={sc ? null : REPORT_PREVIEW_COPY.empty.matrix}>
            {sc && (
              <>
                <p className="opacity-80">
                  {sc.blended.metrics.cells_total} answers across {sc.engines.length} engines · presence {fmtPct(sc.blended.metrics.presence_rate)} · full table in the export
                </p>
                <LowConfidence confidence={sc.blended.confidence} n={sc.blended.measured_cells} />
              </>
            )}
          </Block>
        )}

        {has("competitors") && (
          <Block id="competitors" load={load?.competitors} empty={competitors.length ? null : REPORT_PREVIEW_COPY.empty.competitors}>
            <p className="opacity-80">{(hideCompetitors ? competitors.map((_, i) => letter(i)) : competitors).join(" · ")}</p>
            {hideCompetitors && <p className="mt-0.5 text-2xs opacity-60">Names replaced; the comparison table is suppressed.</p>}
          </Block>
        )}

        {has("sources") && (
          <Block id="sources" load={load?.sources} empty={sources && sources.domains.length ? null : REPORT_PREVIEW_COPY.empty.sources}>
            <ul className="space-y-0.5">
              {sources?.domains.slice(0, 5).map((d) => (
                <li key={d.domain} className="tnum flex justify-between gap-3">
                  <span>{d.domain}</span>
                  <span className="opacity-70">
                    {fmtPct(d.influence, 1)} · {d.brand_present === null ? "n/a" : d.brand_present ? "present" : "absent"}
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        )}

        {has("tasks") && (
          <Block id="tasks" load={load?.tasks} empty={openTasks.length ? null : REPORT_PREVIEW_COPY.empty.tasks}>
            <ul className="space-y-0.5">
              {openTasks.slice(0, 5).map((t) => (
                <li key={t.task_id} className="flex justify-between gap-3">
                  <span className="truncate">{t.title}</span>
                  <span className="shrink-0 opacity-70">{t.status === "in_progress" ? "in progress" : t.status === "in_review" ? "in review" : "to do"}</span>
                </li>
              ))}
            </ul>
          </Block>
        )}

        {has("aux") && (
          <Block id="aux" load={load?.aux} empty={audit ? null : REPORT_PREVIEW_COPY.empty.aux}>
            {audit && (
              <p className="tnum">
                AUX {audit.aux_score === null ? "—" : Math.round(audit.aux_score)} / 100{audit.capped ? " · capped at 72 while a crawler-access failure is open" : ""}
              </p>
            )}
          </Block>
        )}

        {has("attribution") && (
          <section data-section="attribution" data-section-state="no-preview" className="border-t border-line pt-3">
            <H>{SECTION_LABEL.attribution}</H>
            <p role="status" className="opacity-70">
              {REPORT_PREVIEW_COPY.noPreview(SECTION_LABEL.attribution)}
            </p>
          </section>
        )}

        <footer className="border-t pt-3 text-3xs leading-relaxed opacity-75" style={{ borderColor: "color-mix(in oklab, currentColor 15%, transparent)" }}>
          <MethodologyFooterView footer={footer} tz={tz} />
          {!theme?.hide_nominara_brand && <p className="mt-1 opacity-70">Measured by Nominara</p>}
        </footer>
      </div>
    </div>
  );
}
