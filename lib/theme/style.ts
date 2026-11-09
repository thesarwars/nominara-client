/**
 * STORY-097: how an agency's `custom_css` reaches a rendered portal tree. The API stores a sanitised, re-serialised text (design-system
 * `nm-*` selectors, `var(--nm-color-*)` colours); this nests it under one frame's own scope attribute so it can restyle that frame and
 * nothing else on the page. The preview also receives TEXT THE API HAS NOT SANITISED YET (what is typed in the editor), so anything that
 * could end the scope early or reach out is refused here rather than trusted: unbalanced braces, an escape, `<`, `url(`, `@import`.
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
