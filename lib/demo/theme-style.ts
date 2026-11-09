/**
 * DEMO ONLY. A small stand-in for the API's style-override and footer sanitisers (api `src/lib/theme/custom-css.ts`, `email-footer.ts`),
 * enough to answer the same SHAPES: a refusal names constructs, a save reports what it dropped. It is not the API's parser and makes no
 * claim to accept or reject exactly what the API does; the API is the authority.
 */
const CLASSES = new Set(["nm-card", "nm-kpi", "nm-heading", "nm-table", "nm-button", "nm-badge", "nm-nav", "nm-chart"]);
const PROPERTIES = new Set(["color", "background-color", "border-color", "outline-color", "margin", "padding", "gap", "border-radius", "font-size", "font-weight", "letter-spacing", "border", "border-width", "border-style"]);
const FOOTER_TAGS = new Set(["p", "br", "strong", "b", "em", "i", "small", "ul", "li", "a"]);

export type DemoCssResult = { ok: true; css: string | null; dropped: { construct: string; reason: string; kind: "property" | "value" | "selector" | "at_rule" | "rule" }[] } | { ok: false; refused: { construct: string; message: string }[] };

export function demoSanitiseCss(input: string | null | undefined): DemoCssResult {
  const text = (input ?? "").trim();
  if (text === "") return { ok: true, css: null, dropped: [] };
  const refused: { construct: string; message: string }[] = [];
  if (/url\s*\(/i.test(text)) refused.push({ construct: "url()", message: "external references are not allowed" });
  if (/@import/i.test(text)) refused.push({ construct: "@import", message: "imports are not allowed" });
  if (/(^|[;{\s])content\s*:/i.test(text)) refused.push({ construct: "content", message: "generated content is not allowed" });
  if (/position\s*:\s*fixed/i.test(text)) refused.push({ construct: "position: fixed", message: "fixed positioning is not allowed" });
  if (refused.length) return { ok: false, refused };
  const dropped: Extract<DemoCssResult, { ok: true }>["dropped"] = [];
  const kept: string[] = [];
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1]!.trim();
    const cls = /^\.([a-z][a-z0-9-]*)(?::(?:hover|focus-visible|focus|active))?$/.exec(selector)?.[1];
    if (!cls || !CLASSES.has(cls)) {
      dropped.push({ construct: selector, reason: "the selector is not a design-system class", kind: "selector" });
      continue;
    }
    const decls: string[] = [];
    for (const d of m[2]!.split(";")) {
      const [prop, ...rest] = d.split(":");
      if (!prop?.trim()) continue;
      const name = prop.trim().toLowerCase();
      const value = rest.join(":").trim();
      if (!PROPERTIES.has(name)) dropped.push({ construct: name, reason: "the property is not on the allow-list", kind: "property" });
      else if (/(^|\s)(#|rgb|hsl)/i.test(value) && /color|border|background/.test(name)) dropped.push({ construct: `${name}: ${value}`, reason: "colours may only be var(--nm-color-*) tokens", kind: "value" });
      else decls.push(`${name}: ${value}`);
    }
    if (decls.length) kept.push(`${selector} { ${decls.join("; ")}; }`);
  }
  return { ok: true, css: kept.join("\n") || null, dropped };
}

export function demoSanitiseFooter(input: string | null | undefined): { html: string | null; dropped: { construct: string; reason: string }[] } {
  const text = (input ?? "").trim();
  if (text === "") return { html: null, dropped: [] };
  const dropped: { construct: string; reason: string }[] = [];
  // Elements whose CONTENT is the hazard go with it, as on the API.
  const stripped = text.replace(/<(script|style|iframe|object|embed|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (_m, name: string) => {
    dropped.push({ construct: `<${name.toLowerCase()}>`, reason: "the element and its content are not allowed in an email footer" });
    return "";
  });
  const html = stripped.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g, (tag, name: string) => {
    if (FOOTER_TAGS.has(name.toLowerCase())) return tag;
    if (!dropped.some((d) => d.construct === `<${name.toLowerCase()}>`)) dropped.push({ construct: `<${name.toLowerCase()}>`, reason: "the tag is not allowed in an email footer" });
    return "";
  });
  return { html: html.trim() || null, dropped };
}
