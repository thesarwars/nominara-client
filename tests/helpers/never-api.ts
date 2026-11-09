/** An API module whose every function never settles: a screen renders its form and nothing reaches a network. */
export const neverSettles = (mod: Record<string, unknown>) => Object.fromEntries(Object.entries(mod).map(([k, v]) => [k, typeof v === "function" ? () => new Promise(() => undefined) : v]));
