/**
 * DEMO ONLY. Optional wall-clock pin for the demo server, so a screenshot of data the server derives from its own clock (seeded
 * ledger and audit rows, invoice months, "next run" dates, "Nd ago") is the same on every calendar day.
 *
 * Set NOMINARA_DEMO_NOW to an ISO instant and the server's `Date.now()` / `new Date()` start at that instant and then keep running
 * (an offset, not a freeze: the demo's settle timers and "recent" windows still elapse). Unset, nothing is touched.
 * The e2e webServer sets it (playwright.config.ts); a server you start yourself for `pnpm test:e2e` must set it too.
 */
const INSTALLED = Symbol.for("nominara.demo.clock");

export function installDemoClock(iso = process.env.NOMINARA_DEMO_NOW): void {
  if (!iso || process.env.NODE_ENV === "production") return;
  const g = globalThis as unknown as Record<symbol, boolean>;
  if (g[INSTALLED]) return;
  const target = Date.parse(iso);
  if (Number.isNaN(target)) throw new Error(`NOMINARA_DEMO_NOW is not an ISO instant: ${iso}`);
  g[INSTALLED] = true;
  const Real = Date;
  const offset = target - Real.now();
  // A Proxy rather than a subclass: `Date()` without `new` (a string) must keep working, which a class constructor cannot.
  const Pinned = new Proxy(Real, {
    construct: (t, args) => (args.length === 0 ? new t(Real.now() + offset) : new t(...(args as [number]))),
    apply: () => new Real(Real.now() + offset).toString(),
    get: (t, k, r) => (k === "now" ? () => Real.now() + offset : Reflect.get(t, k, r)),
  });
  globalThis.Date = Pinned;
}

installDemoClock();
