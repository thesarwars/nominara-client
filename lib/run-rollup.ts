/**
 * After a run finishes, parse and rollup land seconds later (E2E-B5). The banner polls the scorecards at
 * this interval for at most this many polls before it stops waiting (a bounded wait, never an endless spinner).
 */
export const ROLLUP_POLL_MS = 2000;
export const ROLLUP_MAX_POLLS = 15;
