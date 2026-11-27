import Link from "next/link";
import type { Entitlements, ToolCatalogEntry } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { priceLabel, TOOL_GROUPS, TOOL_SCHEDULE, type ToolKey, type ToolPrice } from "@/lib/credits/schedule";
import { fmtInt } from "@/lib/format";
import { minPlanFor, PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { ent } from "@/lib/session";
import { Icon, type IconName } from "@/components/ui/Icon";

type Unlock = (key: string) => Tier | null;
const lowestPlanGranting: Unlock = (key) => minPlanFor(key, (v) => v === true);

/**
 * Whether a tool's tile is disabled by the plan (FR-DASH-08). Only an entitlement the plan states as `false` disables
 * it: an unread or unknown entitlement is not a refusal (null is not zero), and a tool that names no entitlement is
 * never gated.
 */
export function toolGate(t: ToolPrice, ents: Entitlements | undefined, unlock: Unlock = lowestPlanGranting): { disabled: false } | { disabled: true; plan: Tier | null } {
  if (!t.entitlement || ent(ents, t.entitlement) !== false) return { disabled: false };
  return { disabled: true, plan: unlock(t.entitlement) };
}

/** The one-line question each tool answers, and its icon — launcher rows only. */
const TOOL_ROW: Record<ToolKey, { icon: IconName; q: string }> = {
  visibility_scan: { icon: "search", q: "How does AI answer about my brand?" },
  prompt_research: { icon: "list", q: "Which questions matter, and who wins them?" },
  competitor_finder: { icon: "target", q: "Who does AI put in my category?" },
  aux_audit: { icon: "shield", q: "Can AI agents fetch, parse, and fit this site?" },
  schema_builder: { icon: "layers", q: "Will engines show a price and rating, or a sentence?" },
  compare_runs: { icon: "refresh", q: "What changed between two saved results?" },
};

/**
 * The six tools with their cost ON the tile — including those that cost nothing, which say "free",
 * never blank (FR-DASH-08). Tools never touch scheduled tracking (FR-CRD-23).
 */
export function ToolsStrip({ available, ents, catalog, tools = TOOL_SCHEDULE, unlockPlan = lowestPlanGranting, variant = "strip" }: { available: number | null; ents?: Entitlements; catalog?: readonly ToolCatalogEntry[]; tools?: readonly ToolPrice[]; unlockPlan?: Unlock; variant?: "strip" | "launcher" }) {
  const tile = (t: ToolPrice) => {
    // The served catalog is the authority when it has read: `enabled: false` is the server's word, and it names the plan itself. Until it has (or if its read failed) the entitlement path above stands: an unread catalog is not a refusal.
    const served = catalog?.find((c) => c.tool_key === t.key);
    const gate: { disabled: false } | { disabled: true; plan: Tier | null; named?: string } = served ? (served.enabled ? { disabled: false } : { disabled: true, plan: null, named: served.unlocked_by_plan?.display_name }) : toolGate(t, ents, unlockPlan);
    const launcher = variant === "launcher";
    const row = TOOL_ROW[t.key];
    const parts = t.parts.map((p, i) => {
      const label = `${p.scope ? `${p.scope}: ` : ""}${priceLabel(p.credits)}${p.unit && p.credits > 0 ? ` per ${p.unit}` : ""}`;
      return launcher ? (
        <span key={i} className={`tnum inline-flex min-h-6 items-center rounded-sm px-2 font-mono text-xs/inherit font-semibold whitespace-nowrap ${p.credits === 0 ? "bg-ok-bg text-ok" : "bg-surface-2 text-fg-2"}`}>
          {label}
        </span>
      ) : (
        <span key={i} className="tnum block text-xs/inherit text-muted">
          {label}
        </span>
      );
    });
    const body = launcher ? (
      <>
        <span className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-fg-2">
          <Icon name={row.icon} size={16} />
        </span>
        <span className="text-title font-semibold text-fg">{t.name}</span>
        <span className="col-span-2 text-ui text-fg-2 sm:col-span-1">{row.q}</span>
        <span className="col-span-2 flex flex-wrap items-center gap-1.5 sm:col-span-1 sm:justify-end">{parts}</span>
      </>
    ) : (
      <>
        <span className="text-ui font-medium text-fg">{t.name}</span>
        {parts}
      </>
    );
    const rowGrid = "grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-x-3.5 gap-y-1.5 px-4 py-3.5 sm:grid-cols-[2.25rem_minmax(8.75rem,12.5rem)_minmax(0,1fr)_auto]";
    return (
      <li key={t.key} className={launcher ? "border-b border-line last:border-b-0" : undefined}>
        {gate.disabled ? (
          <div aria-disabled="true" className={launcher ? `${rowGrid} bg-surface-2 text-subtle` : "flex h-full flex-col gap-1 rounded-md border border-dashed border-line bg-surface-2 p-3 text-subtle"}>
            {body}
            <span className={launcher ? "col-span-2 text-xs/inherit text-fg-2 sm:col-start-2 sm:col-span-3" : "text-2xs text-muted"}>{"named" in gate && gate.named ? `Requires the ${gate.named} plan` : gate.plan ? `Requires the ${PLAN_NAME[gate.plan]} plan` : "Not available on your plan"}</span>
          </div>
        ) : (
          <Link href={t.href} className={launcher ? `${rowGrid} hover:bg-canvas` : "flex h-full flex-col gap-1 rounded-md border border-line p-3 hover:border-line-strong hover:bg-surface-2"}>
            {body}
          </Link>
        )}
      </li>
    );
  };
  const header = (
    <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
      <div className="flex items-center gap-3">
        <span className="grid size-8 place-items-center rounded-md border border-line bg-surface-2 text-fg-2">
          <Icon name="tools" size={15} />
        </span>
        <div>
          <h2 id="tools-h" className="text-ui font-semibold text-fg">
            Tools
          </h2>
          <p className="text-xs text-muted">Never touches your scheduled tracking{available !== null ? ` · ${fmtInt(available)} credits available` : ""}</p>
        </div>
      </div>
      <Link href="/tools" className="inline-flex items-center gap-1 text-xs/inherit font-medium text-primary-ink hover:underline">
        All tools <Icon name="arrowRight" size={12} />
      </Link>
    </header>
  );
  if (variant === "launcher") {
    return (
      <section aria-labelledby="tools-h" className="overflow-hidden rounded-xl border border-line bg-surface">
        <h2 id="tools-h" className="sr-only">
          Tools
        </h2>
        {TOOL_GROUPS.map((g, gi) => {
          const members = g.tools.flatMap((k) => tools.filter((t) => t.key === k));
          return (
            <div key={g.title} role="group" aria-labelledby={`tools-g-${gi}`}>
              <div className={`flex flex-wrap items-center justify-between gap-2.5 border-b border-line bg-canvas px-4 py-3${gi > 0 ? " border-t" : ""}`}>
                <h3 id={`tools-g-${gi}`} className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
                  {g.title}
                </h3>
                <span className="text-xs/inherit text-muted">{g.blurb}</span>
              </div>
              <ul>{members.map((t) => tile(t))}</ul>
            </div>
          );
        })}
        <p className="border-t border-line bg-canvas px-4 py-3 text-ui text-fg-2">
          <span>{METRIC_COPY.tools_not_tracked}</span> <span>{METRIC_COPY.scheduled_tracking_continues}</span>
        </p>
      </section>
    );
  }
  return (
    <section aria-labelledby="tools-h" className="rounded-lg border border-line bg-surface">
      {header}
      <ul className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">{tools.map((t) => tile(t))}</ul>
      <p className="sr-only">{METRIC_COPY.tools_not_tracked}</p>
    </section>
  );
}
