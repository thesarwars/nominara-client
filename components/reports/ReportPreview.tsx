"use client";

import type { CSSProperties } from "react";
import type { GrowthMap, Scorecards } from "@/lib/api/contract";
import type { AuxAudit } from "@/lib/api/contract";
import type { Task } from "@/lib/api/pending";
import type { AgencyTheme, MethodologyFooter, ReportSection, SourceIndex } from "@/lib/api/contract";
import { MethodologyFooterView } from "./MethodologyFooterView";
import { BLEND_WITHHELD_COPY, REPORT_LOW_CONFIDENCE_COPY } from "@/lib/copy/metrics";
import { DASH, fmtPct, fmtScore } from "@/lib/format";
import { BlendedInline, blendOfScorecards, ConfidenceTag } from "@/components/metrics";
import { Skeleton } from "@/components/ui/States";
import { portalLogoSrc } from "@/lib/theme/assets";

export const SECTION_LABEL: Record<ReportSection, string> = { overview: "Visibility overview", growth_map: "Growth Map", matrix: "Prompt matrix", competitors: "Competitors", sources: "Sources", tasks: "Action plan", aux: "AUX health", attribution: "Attribution" };

const letter = (i: number) => `Competitor ${String.fromCharCode(65 + i)}`;

function H({ children }: { children: string }) {
  return (
    <h3 className="mb-1.5 text-2xs font-semibold tracking-wide uppercase" style={{ color: "var(--rp-primary)" }}>
      {children}
    </h3>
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
  tz: string;
}) {
  const style = { "--rp-primary": theme?.color_primary ?? "var(--n-primary)", "--rp-accent": theme?.color_accent ?? "var(--n-accent)", background: theme?.color_bg ?? "var(--n-surface)", color: theme?.color_fg ?? "var(--n-fg)" } as CSSProperties;
  const has = (s: ReportSection) => sections.includes(s);
  return (
    <div className="overflow-hidden rounded-lg border border-line shadow-sm" style={style} aria-label="Report preview">
      <div className="h-1.5" style={{ background: "var(--rp-primary)" }} />
      <div className="space-y-5 p-6 text-xs/inherit">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-2xs tracking-wide uppercase opacity-60">{theme?.name ?? "Report"}</p>
            <h2 className="text-lg/inherit font-semibold">{projectName} — AI visibility</h2>
            <p className="opacity-70">Last {timeframe}</p>
          </div>
          {portalLogoSrc(theme?.logo_url) && <img src={portalLogoSrc(theme?.logo_url)!} alt="" className="h-8" />}
        </header>

        {sections.length === 0 && <p className="opacity-60">Pick at least one section.</p>}

        {has("overview") &&
          (sc ? (
            <section>
              <H>{SECTION_LABEL.overview}</H>
              <p>
                {(() => {
                  const b = blendOfScorecards(sc);
                  return b.engines ? <BlendedInline className="text-2xl" score={b.score} engines={b.engines} /> : b.score === null ? <span className="tnum text-2xl font-semibold">{DASH}</span> : <span className="text-sm opacity-70" data-blend-withheld="none">{BLEND_WITHHELD_COPY.none}</span>;
                })()}{" "}
                <span className="opacity-70">blended Visibility Score</span>
              </p>
              <LowConfidence confidence={sc.blended.confidence} n={sc.blended.measured_cells} />
            </section>
          ) : (
            <Skeleton className="h-12 w-full" />
          ))}

        {has("growth_map") && gm && (
          <section>
            <H>{SECTION_LABEL.growth_map}</H>
            <p className="tnum">
              {fmtScore(gm.summary.visibility_start)} → {fmtScore(gm.summary.visibility_end)}{" "}
              <span className="opacity-70">over the window · {gm.milestones.length} milestone{gm.milestones.length === 1 ? "" : "s"} pinned</span>
            </p>
          </section>
        )}

        {has("matrix") && sc && (
          <section>
            <H>{SECTION_LABEL.matrix}</H>
            <p className="opacity-80">
              {sc.blended.metrics.cells_total} answers across {sc.engines.length} engines · presence {fmtPct(sc.blended.metrics.presence_rate)} · full table in the export
            </p>
            <LowConfidence confidence={sc.blended.confidence} n={sc.blended.measured_cells} />
          </section>
        )}

        {has("competitors") && (
          <section>
            <H>{SECTION_LABEL.competitors}</H>
            {competitors.length ? <p className="opacity-80">{(hideCompetitors ? competitors.map((_, i) => letter(i)) : competitors).join(" · ")}</p> : <p className="opacity-60">No tracked competitors.</p>}
            {hideCompetitors && <p className="mt-0.5 text-2xs opacity-60">Names replaced; the comparison table is suppressed.</p>}
          </section>
        )}

        {has("sources") && sources && (
          <section>
            <H>{SECTION_LABEL.sources}</H>
            <ul className="space-y-0.5">
              {sources.domains.slice(0, 5).map((d) => (
                <li key={d.domain} className="tnum flex justify-between gap-3">
                  <span>{d.domain}</span>
                  <span className="opacity-70">
                    {fmtPct(d.influence, 1)} · {d.brand_present === null ? "n/a" : d.brand_present ? "present" : "absent"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {has("tasks") && tasks && (
          <section>
            <H>{SECTION_LABEL.tasks}</H>
            <ul className="space-y-0.5">
              {tasks
                .filter((t) => t.status === "todo" || t.status === "in_progress" || t.status === "in_review")
                .slice(0, 5)
                .map((t) => (
                  <li key={t.task_id} className="flex justify-between gap-3">
                    <span className="truncate">{t.title}</span>
                    <span className="shrink-0 opacity-70">{t.status === "in_progress" ? "in progress" : t.status === "in_review" ? "in review" : "to do"}</span>
                  </li>
                ))}
            </ul>
          </section>
        )}

        {has("aux") && audit && (
          <section>
            <H>{SECTION_LABEL.aux}</H>
            <p className="tnum">
              AUX {audit.aux_score === null ? "—" : Math.round(audit.aux_score)} / 100{audit.capped ? " · capped at 72 while a crawler-access failure is open" : ""}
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
