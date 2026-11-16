/**
 * Time to the first parsed cell on onboarding step 5 (FR-ONB-05: "the first parsed cell renders within 90 s p50").
 * Two User Timing marks make it measurable without any telemetry dependency: the panel's appearance, and the first render that
 * shows at least one captured answer. A mark of this kind is only a measurement; nothing reads it to decide what the screen shows.
 */
export const FIRST_RESULTS_MARK = "nm:onboarding:first-results";
export const FIRST_CELL_MARK = "nm:onboarding:first-cell";
/** The documented objective, a p50. One sample under it is a necessary check; the population figure needs real telemetry. */
export const FIRST_CELL_OBJECTIVE_MS = 90_000;
