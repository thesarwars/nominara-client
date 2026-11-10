"use client";

import { useState } from "react";
import { PortalReport } from "@/components/portal/PortalReport";
import { PortalReadsContext } from "@/components/portal/portal-reads";
import { SAMPLE_READS, sampleOverview } from "@/lib/theme/preview-sample";
import { editorLogoSrc } from "@/lib/theme/assets";
import type { AgencyThemeAdmin } from "@/lib/api/contract";

/**
 * The theme editor's preview (STORY-097 scenario 3): the portal's OWN component tree, `PortalReport`, rendered with the pending theme.
 * `theme.custom_css` MUST be the saved, API-sanitised value: text typed in the editor is never applied here (`cssPending` says so).
 * Only the data is stand-in: labelled sample figures instead of a share token's reads, and no view beat is reported.
 */
export function ThemePreview({ theme, agency, cssPending = false }: { theme: AgencyThemeAdmin; agency: string; cssPending?: boolean }) {
  const [tf, setTf] = useState<string | undefined>(undefined);
  return (
    <div className="overflow-hidden rounded-lg border border-line" aria-label="Portal preview">
      <p className="border-b border-line bg-surface-2 px-3 py-1.5 text-2xs text-muted">Sample figures — this shows how your theme looks in the client portal, not your client&apos;s data.{cssPending ? " Your unsaved CSS is not shown." : ""}</p>
      <PortalReadsContext.Provider value={SAMPLE_READS}>
        <PortalReport overview={sampleOverview(theme, agency)} timeframe={tf} onTimeframe={setTf} onGone={noop} onGate={noop} beats={false} landmark={false} logoSrc={(u) => editorLogoSrc(u, theme.theme_id, "logo_light")} />
      </PortalReadsContext.Provider>
    </div>
  );
}

const noop = () => undefined;
