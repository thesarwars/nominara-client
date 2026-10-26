export type ColorRole = "primary" | "comparison" | "baseline";

/**
 * Line style by series role (ui-ux §7): the brand series is solid, competitors dashed, the baseline dotted, so a printed or
 * photocopied chart is still readable. A gap is never bridged: `spanGaps` is false for every role.
 */
export function seriesStyle(role: ColorRole): { width: number; dash: number[] | undefined; spanGaps: false } {
  return {
    width: role === "primary" ? 2.2 : 1.4,
    dash: role === "comparison" ? [6, 4] : role === "baseline" ? [2, 3] : undefined,
    spanGaps: false,
  };
}
