"use client";

import type { CSSProperties } from "react";
import type { GrowthMap, Scorecards } from "@/lib/api/contract";
import type { MethodologyFooter } from "@/lib/api/contract";
import type { AuxAudit, ReportSection, Task } from "@/lib/api/pending";
import type { AgencyTheme, SourceIndex } from "@/lib/api/contract";
import { engineLabel } from "@/lib/engines";
import { fmtDateTime, fmtPct, fmtScore } from "@/lib/format";
import { Skeleton } from "@/components/ui/States";

export const SECTION_LABEL: Record<ReportSection, string> = { overview: "Visibility overview", growth_map: "Growth Map", matrix: "Prompt matrix", competitors: "Competitors", sources: "Sources", tasks: "Action plan", aux: "AUX health" };

const letter = (i: number) => `Competitor ${String.fromCharCode(65 + i)}`;

function H({ children }: { children: string }) {
  return (
    <h3 className="mb-1.5 text-[11px] font-semibold tracking-wide uppercase" style={{ color: "var(--rp-primary)" }}>
      {children}
    </h3>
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
  footer: MethodologyFooter | undefined;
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
      <div className="space-y-5 p-6 text-[12px]">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] tracking-wide uppercase opacity-60">{theme?.name ?? "Report"}</p>
            <h2 className="text-[18px] font-semibold">{projectName} — AI visibility</h2>
            <p className="opacity-70">Last {timeframe}</p>
          </div>
          {theme?.logo_url && <img src={theme.logo_url} alt="" className="h-8" />}
        </header>

        {sections.length === 0 && <p className="opacity-60">Pick at least one section.</p>}

        {has("overview") &&
          (sc ? (
            <section>
              <H>{SECTION_LABEL.overview}</H>
              <p>
                <span className="tnum text-[22px] font-semibold">{fmtScore(sc.blended.visibility_score)}</span> <span className="opacity-70">blended Visibility Score</span>
              </p>
              <p className="tnum mt-1 opacity-80">{sc.engines.map((e) => `${engineLabel(e.engine_key)} ${fmtScore(e.visibility_score)}`).join(" · ")}</p>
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
          </section>
        )}

        {has("competitors") && (
          <section>
            <H>{SECTION_LABEL.competitors}</H>
            {competitors.length ? <p className="opacity-80">{(hideCompetitors ? competitors.map((_, i) => letter(i)) : competitors).join(" · ")}</p> : <p className="opacity-60">No tracked competitors.</p>}
            {hideCompetitors && <p className="mt-0.5 text-[11px] opacity-60">Names replaced; the comparison table is suppressed.</p>}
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
                .filter((t) => t.status === "todo" || t.status === "in_progress")
                .slice(0, 5)
                .map((t) => (
                  <li key={t.task_id} className="flex justify-between gap-3">
                    <span className="truncate">{t.title}</span>
                    <span className="shrink-0 opacity-70">{t.status === "in_progress" ? "in progress" : "to do"}</span>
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

        <footer className="border-t pt-3 text-[10px] leading-relaxed opacity-75" style={{ borderColor: "color-mix(in oklab, currentColor 15%, transparent)" }}>
          {footer ? (
            <>
              <p className="tnum">
                Data through {footer.data_through ? fmtDateTime(footer.data_through, tz) : "n/a (nothing measured yet)"} · {footer.timeframe} · {footer.sample_size} answers · live-capture ratio {footer.live_capture_ratio === null ? "n/a" : fmtPct(footer.live_capture_ratio)} · scoring {footer.scoring_version}
                {footer.weight_overrides ? " · custom weights" : ""}
              </p>
              <p>Engines: {footer.engines.join(", ")}</p>
              <p>{footer.note}</p>
            </>
          ) : (
            <Skeleton className="h-8 w-full" />
          )}
          {!theme?.hide_nominara_brand && <p className="mt-1 opacity-70">Measured by Nominara</p>}
        </footer>
      </div>
    </div>
  );
}
