import Link from "next/link";
import type { Entitlements, ToolCatalogEntry } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { priceLabel, TOOL_GROUPS, TOOL_SCHEDULE, type ToolPrice } from "@/lib/credits/schedule";
import { fmtInt } from "@/lib/format";
import { minPlanFor, PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { ent } from "@/lib/session";
import { Icon } from "@/components/ui/Icon";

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

/**
 * The six tools with their cost ON the tile — including those that cost nothing, which say "free",
 * never blank (FR-DASH-08). Tools never touch scheduled tracking (FR-CRD-23).
 */
export function ToolsStrip({ available, ents, catalog, tools = TOOL_SCHEDULE, unlockPlan = lowestPlanGranting, variant = "strip" }: { available: number | null; ents?: Entitlements; catalog?: readonly ToolCatalogEntry[]; tools?: readonly ToolPrice[]; unlockPlan?: Unlock; variant?: "strip" | "launcher" }) {
  const tile = (t: ToolPrice) => {
    // The served catalog is the authority when it has read: `enabled: false` is the server's word, and it names the plan itself. Until it has (or if its read failed) the entitlement path above stands: an unread catalog is not a refusal.
    const served = catalog?.find((c) => c.tool_key === t.key);
    const gate: { disabled: false } | { disabled: true; plan: Tier | null; named?: string } = served ? (served.enabled ? { disabled: false } : { disabled: true, plan: null, named: served.unlocked_by_plan?.display_name }) : toolGate(t, ents, unlockPlan);
    const body = (
      <>
        <span className="text-ui font-medium text-fg">{t.name}</span>
        {t.parts.map((p, i) => (
          <span key={i} className="tnum block text-xs/inherit text-muted">
            {p.scope ? `${p.scope}: ` : ""}
            {priceLabel(p.credits)}
            {p.unit && p.credits > 0 ? ` per ${p.unit}` : ""}
          </span>
        ))}
      </>
    );
    return (
      <li key={t.key}>
        {gate.disabled ? (
          <div aria-disabled="true" className="flex h-full flex-col gap-1 rounded-md border border-dashed border-line bg-surface-2 p-3 text-subtle">
            {body}
            <span className="text-2xs text-muted">{"named" in gate && gate.named ? `Requires the ${gate.named} plan` : gate.plan ? `Requires the ${PLAN_NAME[gate.plan]} plan` : "Not available on your plan"}</span>
          </div>
        ) : (
          <Link href={t.href} className="flex h-full flex-col gap-1 rounded-md border border-line p-3 hover:border-line-strong hover:bg-surface-2">
            {body}
          </Link>
        )}
      </li>
    );
  };
  return (
    <section aria-labelledby="tools-h" className="rounded-lg border border-line bg-surface">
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
      {variant === "launcher" ? (
        <div className="space-y-4 p-4">
          {TOOL_GROUPS.map((g, gi) => {
            const members = g.tools.flatMap((k) => tools.filter((t) => t.key === k));
            return (
              <div key={g.title} role="group" aria-labelledby={`tools-g-${gi}`} className="space-y-2">
                <h3 id={`tools-g-${gi}`} className="text-xs/inherit font-semibold text-fg-2">
                  {g.title}
                </h3>
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{members.map((t) => tile(t))}</ul>
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">{tools.map((t) => tile(t))}</ul>
      )}
      {variant === "launcher" ? (
        <p className="border-t border-line px-4 py-3 text-ui text-fg-2">
          <span>{METRIC_COPY.tools_not_tracked}</span> <span>{METRIC_COPY.scheduled_tracking_continues}</span>
        </p>
      ) : (
        <p className="sr-only">{METRIC_COPY.tools_not_tracked}</p>
      )}
    </section>
  );
}
