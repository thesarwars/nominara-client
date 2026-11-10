import type { Persona } from "@/lib/api/contract";

/**
 * Persona answers set visible, reversible defaults (page-inventory §2 step 2): an agency reveals
 * white-label navigation; a technical persona lands on the AUX tab; a communications persona
 * enables sentiment alerts. Skipping applies the mixed defaults.
 *
 * `sentimentAlerts` is the persona's reading only. The real setting is the member's own (STORY-195 AC5, decision 96a: on for every member until they turn it off,
 * `PATCH notification-preferences`), shown and changed on the persona step and in Settings > Preferences; nothing here writes it.
 */
export interface PersonaDefaults {
  whiteLabelNav: boolean;
  projectLandingTab: "overview" | "aux";
  sentimentAlerts: boolean;
}

export function personaDefaults(p: Persona | null | undefined): PersonaDefaults {
  if (!p || p.skipped) return { whiteLabelNav: false, projectLandingTab: "overview", sentimentAlerts: false };
  return {
    whiteLabelNav: p.org_type === "agency",
    projectLandingTab: p.focus === "technical_seo" ? "aux" : "overview",
    sentimentAlerts: p.focus === "corporate_pr",
  };
}
