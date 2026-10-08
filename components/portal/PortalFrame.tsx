import type { CSSProperties, ReactNode } from "react";
import type { MethodologyFooter } from "@/lib/api/contract";
import type { AgencyTheme } from "@/lib/api/contract";
import { fmtDateTime, fmtInt, fmtPct, fmtScore } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";

/** Theme tokens for the portal tree — the same CSS custom properties the stored theme drives (§2). */
export function themeStyle(t: Pick<AgencyTheme, "color_primary" | "color_accent" | "color_bg" | "color_fg">): CSSProperties {
  // A null colour means "inherit the default theme" (D6): the variable is left unset and the fallback applies.
  return {
    "--pt-primary": t.color_primary ?? undefined,
    "--pt-accent": t.color_accent ?? undefined,
    "--pt-bg": t.color_bg ?? undefined,
    "--pt-fg": t.color_fg ?? undefined,
    background: "var(--pt-bg, var(--n-surface))",
    color: "var(--pt-fg, var(--n-fg))",
  } as CSSProperties;
}

/** The client portal frame: agency header, read-only body, the methodology footer. Used by /r/{token} and the theme preview. */
export function PortalFrame({ theme, agency, title, subtitle, footer, tz, children }: { theme: AgencyTheme; agency: string; title: string; subtitle: string; footer: MethodologyFooter | null; tz: string; children: ReactNode }) {
  return (
    <div className="min-h-full" style={themeStyle(theme)}>
      <header className="border-b py-4" style={{ borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" }}>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-6">
          {theme.logo_url ? <img src={theme.logo_url} alt={agency} className="h-8" /> : <span className="text-[15px] font-semibold" style={{ color: "var(--pt-primary)" }}>{agency}</span>}
          <span className="ml-auto inline-flex items-center gap-1 text-[12px] opacity-70">
            <Icon name="shield" size={12} /> read-only view
          </span>
        </div>
        <div className="mx-auto mt-3 max-w-5xl px-6">
          <h1 className="text-[20px] font-semibold">{title}</h1>
          <p className="text-[13px] opacity-70">{subtitle}</p>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-6 py-6">{children}</main>
      <footer className="mx-auto max-w-5xl px-6 pb-8 text-[11px] leading-relaxed opacity-70">
        {footer && (
          <>
            <p className="tnum">
              Data through {fmtDateTime(footer.data_through, tz)} · {footer.timeframe} · {fmtInt(footer.sample_size)} answers · live-capture ratio {footer.live_capture_ratio === null ? "n/a" : fmtPct(footer.live_capture_ratio)} · scoring {footer.scoring_version}
            </p>
            <p>Engines: {footer.engines.join(", ")}</p>
            <p>{footer.note}</p>
          </>
        )}
        {!theme.hide_nominara_brand && <p className="mt-1">Measured by Nominara</p>}
      </footer>
    </div>
  );
}

export function PortalKpis({ visibility, delta, sentiment, citations, timeframe }: { visibility: number | null; delta: number | null; sentiment: number | null; citations: number | null; timeframe: string }) {
  const card = "rounded-lg border p-4";
  const border = { borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" };
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className={card} style={border}>
        <p className="text-[11px] tracking-wide uppercase opacity-60">Visibility</p>
        <p className="tnum text-[26px] font-semibold" style={{ color: "var(--pt-primary)" }}>
          {fmtScore(visibility)}
          {delta !== null && (
            <span className="ml-2 text-[13px] font-medium">
              {delta > 0 ? "▲ +" : delta < 0 ? "▼ −" : "▬ "}
              {Math.abs(delta).toFixed(1)} ({timeframe})
            </span>
          )}
        </p>
      </div>
      <div className={card} style={border}>
        <p className="text-[11px] tracking-wide uppercase opacity-60">Sentiment</p>
        <p className="tnum text-[26px] font-semibold">
          {sentiment === null ? "—" : Math.round(sentiment)} <span className="text-[13px] font-medium">{sentiment === null ? "" : sentiment >= 70 ? "Positive" : sentiment >= 45 ? "Neutral" : "Negative"}</span>
        </p>
      </div>
      <div className={card} style={border}>
        <p className="text-[11px] tracking-wide uppercase opacity-60">Citations</p>
        <p className="tnum text-[26px] font-semibold">{citations === null ? "—" : fmtInt(citations)}</p>
      </div>
    </div>
  );
}
