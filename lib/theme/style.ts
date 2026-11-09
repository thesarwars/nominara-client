/**
 * STORY-097: how an agency's `custom_css` reaches a rendered portal tree. The API stores a sanitised, re-serialised text (design-system
 * `nm-*` selectors, `var(--nm-color-*)` colours); this nests it under one frame's own scope attribute so it can restyle that frame and
 * nothing else on the page. Callers pass ONLY that API-sanitised text (the editor preview shows the saved value, never a typed draft: a
 * client-side filter cannot make unsanitised CSS safe). The checks below are a cheap backstop on stored text, not a sanitiser.
 */
export function scopeCustomCss(css: string | null | undefined, scope: string): string | null {
  const text = (css ?? "").trim();
  if (text === "") return null;
  if (/[\\<]|url\s*\(|@import/i.test(text)) return null;
  let depth = 0;
  for (const ch of text) {
    if (ch === "{") depth += 1;
    if (ch === "}") depth -= 1;
    if (depth < 0) return null;
  }
  if (depth !== 0) return null;
  return `[data-nm-scope="${scope.replace(/["\\]/g, "")}"] { ${text} }`;
}

/** The classes a `custom_css` selector may name (the API's list, decision 67(m)); the portal tree carries each as a hook. */
export const DESIGN_SYSTEM_CLASSES = ["nm-card", "nm-kpi", "nm-heading", "nm-table", "nm-button", "nm-badge", "nm-nav", "nm-chart"] as const;
/** The only colours a rule may use: tokens the theme's own contrast check already covers (decision 67(c)). */
export const CSS_COLOUR_TOKENS = ["--nm-color-primary", "--nm-color-accent", "--nm-color-bg", "--nm-color-fg"] as const;
/** The API's own bounds (contracts/agency/theme.schema.ts). */
export const MAX_CUSTOM_CSS_LENGTH = 20_000;
export const MAX_EMAIL_FOOTER_LENGTH = 2_000;
