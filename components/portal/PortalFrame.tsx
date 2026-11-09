import { useId, type CSSProperties, type ReactNode } from "react";
import type { AgencyTheme, PortalFooter } from "@/lib/api/contract";
import { MethodologyFooterView } from "@/components/reports/MethodologyFooterView";
import { DASH, fmtInt } from "@/lib/format";
import { BlendedInline, type BlendOf } from "@/components/metrics";
import { BLEND_WITHHELD_COPY, type BlendWithheldReason } from "@/lib/copy/metrics";
import { Icon } from "@/components/ui/Icon";
import { ThemeStyle } from "./ThemeStyle";

/** The part of a theme the portal tree renders: what the API's portal overview carries (no mail fields, no editor-only asset paths). */
export type PortalThemeProps = Pick<AgencyTheme, "color_primary" | "color_accent" | "color_bg" | "color_fg" | "logo_url" | "hide_nominara_brand" | "custom_css">;

/** Theme tokens for the portal tree — the same CSS custom properties the stored theme drives (§2). */
export function themeStyle(t: Pick<PortalThemeProps, "color_primary" | "color_accent" | "color_bg" | "color_fg">): CSSProperties {
  // A null colour means "inherit the default theme" (D6): the variable is left unset and the fallback applies.
  return {
    "--pt-primary": t.color_primary ?? undefined,
    "--pt-accent": t.color_accent ?? undefined,
    "--pt-bg": t.color_bg ?? undefined,
    "--pt-fg": t.color_fg ?? undefined,
    // The four colour tokens an agency's `custom_css` may reference (decision 67(c)); each falls back to the platform default the same way the frame does.
    "--nm-color-primary": "var(--pt-primary, var(--n-primary))",
    "--nm-color-accent": "var(--pt-accent, var(--n-accent))",
    "--nm-color-bg": "var(--pt-bg, var(--n-surface))",
    "--nm-color-fg": "var(--pt-fg, var(--n-fg))",
    background: "var(--pt-bg, var(--n-surface))",
    color: "var(--pt-fg, var(--n-fg))",
  } as CSSProperties;
}

/** The client portal frame: agency header, read-only body, the methodology footer. Used by /r/{token} and the theme preview. */
export function PortalFrame({ theme, agency, title, subtitle, footer, tz, children, landmark = true }: { theme: PortalThemeProps; agency: string; title: string; subtitle: string; footer: PortalFooter | null; tz: string; children: ReactNode; /** False when the frame is embedded in a page that already has a main landmark (the theme preview). */ landmark?: boolean }) {
  const Body = landmark ? "main" : "div";
  const scope = useId();
  return (
    <div className="min-h-full" data-nm-scope={scope} style={themeStyle(theme)}>
      <ThemeStyle css={theme.custom_css} scope={scope} />
      <header className="border-b py-4" style={{ borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" }}>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-6">
          {theme.logo_url ? <img src={theme.logo_url} alt={agency} className="h-8" /> : <span className="text-title font-semibold" style={{ color: "var(--pt-primary)" }}>{agency}</span>}
          <span className="nm-badge ml-auto inline-flex items-center gap-1 text-xs/inherit opacity-70">
            <Icon name="shield" size={12} /> read-only view
          </span>
        </div>
        <div className="mx-auto mt-3 max-w-5xl px-6">
          <h1 className="nm-heading text-xl/inherit font-semibold">{title}</h1>
          <p className="text-ui opacity-70">{subtitle}</p>
        </div>
      </header>
      <Body className="mx-auto max-w-5xl space-y-6 px-6 py-6">{children}</Body>
      <footer className="mx-auto max-w-5xl px-6 pb-8 text-2xs leading-relaxed opacity-70">
        <MethodologyFooterView footer={footer} tz={tz} />
        {!theme.hide_nominara_brand && <p className="mt-1">Measured by Nominara</p>}
      </footer>
    </div>
  );
}

/**
 * `withheld` says why the blend has no per-engine set behind it. A withheld blend renders that reason and no delta: a movement of a
 * number that is not shown would still be a claim about it. A dash is reserved for a score that was not measured.
 */
export function PortalKpis({ visibility, withheld = "not_shared", delta, sentiment, citations, timeframe }: { visibility: BlendOf; withheld?: BlendWithheldReason; delta: number | null; sentiment: number | null; citations: number | null; timeframe: string }) {
  const card = "nm-card nm-kpi rounded-lg border p-4";
  const border = { borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" };
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className={card} style={border}>
        <p className="text-2xs tracking-wide uppercase opacity-60">Visibility</p>
        <p className="tnum text-figure font-semibold" style={{ color: "var(--pt-primary)" }}>
          {visibility.engines ? <BlendedInline score={visibility.score} engines={visibility.engines} className="[&>span:last-child]:mt-1 [&>span:last-child]:block [&>span:last-child]:leading-snug" /> : visibility.score === null ? DASH : <span className="text-xs font-normal" style={{ color: "var(--pt-fg)" }} data-blend-withheld={withheld}>{BLEND_WITHHELD_COPY[withheld]}</span>}
          {delta !== null && visibility.engines && (
            <span className="mt-1 block text-ui font-medium">
              {delta > 0 ? "▲ +" : delta < 0 ? "▼ −" : "▬ "}
              {Math.abs(delta).toFixed(1)} ({timeframe})
            </span>
          )}
        </p>
      </div>
      <div className={card} style={border}>
        <p className="text-2xs tracking-wide uppercase opacity-60">Sentiment</p>
        <p className="tnum text-figure font-semibold">
          {sentiment === null ? "—" : Math.round(sentiment)} <span className="text-ui font-medium">{sentiment === null ? "" : sentiment >= 70 ? "Positive" : sentiment >= 45 ? "Neutral" : "Negative"}</span>
        </p>
      </div>
      <div className={card} style={border}>
        <p className="text-2xs tracking-wide uppercase opacity-60">Citations</p>
        <p className="tnum text-figure font-semibold">{citations === null ? "—" : fmtInt(citations)}</p>
      </div>
    </div>
  );
}
