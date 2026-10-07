/**
 * The fixed 8-hue categorical ramp (ui-ux §7), read from the tokens at render time so charts never
 * carry a literal colour. Slot 1 is always the brand; 8 is the baseline.
 */
export const RAMP_VARS = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `--n-ramp-${i}`);

export function cssVar(name: string, fallback = "currentColor"): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function rampColor(index: number): string {
  return cssVar(RAMP_VARS[Math.min(index, RAMP_VARS.length - 1)]!);
}
