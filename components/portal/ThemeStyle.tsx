"use client";

import { useEffect } from "react";
import { scopeCustomCss } from "@/lib/theme/style";

/**
 * Applies an agency's `custom_css` to ONE portal frame. It goes in through a constructable stylesheet, not a <style> element, so the
 * portal's CSP (`style-src 'self' 'nonce-…'`, no inline styles) is neither relaxed nor needed: CSSOM is not an inline style. A browser
 * without constructable stylesheets simply shows the theme without the override.
 */
export function ThemeStyle({ css, scope }: { css: string | null | undefined; scope: string }) {
  useEffect(() => {
    const scoped = scopeCustomCss(css, scope);
    if (!scoped || typeof CSSStyleSheet === "undefined" || !("adoptedStyleSheets" in document)) return;
    const sheet = new CSSStyleSheet();
    try {
      sheet.replaceSync(scoped);
    } catch {
      return; // a stylesheet the browser cannot parse is not applied
    }
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    };
  }, [css, scope]);
  return null;
}
