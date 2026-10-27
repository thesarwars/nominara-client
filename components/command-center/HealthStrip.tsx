"use client";

import Link from "next/link";
import { useEffect } from "react";
import type { Entitlements, Wallet } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { creditTone, limitTone } from "@/lib/credits/escalation";
import { fmtDate, fmtInt } from "@/lib/format";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { entNumber } from "@/lib/session";
import { useLiveStore } from "@/lib/stores/useLiveStore";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/**
 * Workspace health (FR-DASH-05): projects and prompts used/limit, the credit balance with its
 * expiring-soon detail, and the plan. Credits amber below 25% of the grant and red below 10%;
 * structural limits amber at 90% with a link to the add-on. Each crossing notifies ONCE per cycle.
 *
 * INTERIM (STORY-089 Health AC3): the once-per-cycle flag is keyed by user + workspace + cycle_end + tone, so it is per
 * person rather than per browser and workspace — but it still lives in this browser. The durable, server-produced
 * once-per-cycle `credits.threshold` event is STORY-068's; when it lands, this flag goes (follow-up).
 */
export function HealthStrip({ ws, userId, ents, wallet, projectsUsed, promptsUsed }: { ws: string; userId: string | null; ents: Entitlements; wallet: Wallet; projectsUsed: number; promptsUsed: number }) {
  const projectsLimit = entNumber(ents, "projects.max");
  const promptsLimit = entNumber(ents, "prompts.max_total");
  const grant = entNumber(ents, "credits.included_per_cycle");
  const tone = creditTone(wallet.available, grant);
  const notify = useLiveStore((s) => s.notify);
  const depleted = wallet.available === 0;

  useEffect(() => {
    if (tone === "normal") return;
    if (!userId) return; // whose notice it is must be known before it can be recorded as shown
    const key = `nominara.threshold.${userId}.${ws}.${wallet.cycle_end}.${depleted ? "depleted" : tone}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      return;
    }
    notify({
      title: depleted ? "Credits used up for this cycle" : `Credits below ${tone === "red" ? "10%" : "25%"} of your grant`,
      body: depleted ? METRIC_COPY.scheduled_tracking_continues : `${fmtInt(wallet.available)} credits left until ${fmtDate(wallet.cycle_end)}.`,
      href: "/settings/billing",
    });
  }, [depleted, notify, tone, userId, wallet.available, wallet.cycle_end, ws]);

  const limit = (label: string, used: number, max: number | null, addon: string) => {
    const t = limitTone(used, max);
    return (
      <div className="flex items-baseline gap-1.5">
        <span className="text-xs/inherit text-muted">{label}</span>
        <span className={cx("tnum text-[15px] font-semibold", t === "amber" ? "text-warn" : "text-fg")}>
          {fmtInt(used)} <span className="font-normal text-muted">of {max === null ? "unlimited" : fmtInt(max)}</span>
        </span>
        {t === "amber" && (
          <Link href={`/settings/billing?addon=${addon}`} className="text-xs/inherit font-medium text-warn underline">
            add more
          </Link>
        )}
      </div>
    );
  };

  return (
    <section aria-label="Workspace health" className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-lg border border-line bg-surface px-4 py-3">
      <span className="text-2xs font-semibold tracking-wide text-muted uppercase">Workspace health</span>
      {limit("Projects", projectsUsed, projectsLimit, "extra_project")}
      {limit("Prompts", promptsUsed, promptsLimit, "extra_project")}
      <div className={cx("flex flex-wrap items-center gap-x-2 text-ui", tone === "red" ? "text-critical" : tone === "amber" ? "text-warn" : "text-fg-2")}>
        <Icon name="credit" size={11} className={tone === "normal" ? "text-primary" : ""} />
        <span className="tnum font-semibold">{fmtInt(wallet.available)} available</span>
        {wallet.expiring_soon && (
          <span className="tnum text-muted">
            · {fmtInt(wallet.expiring_soon.credits)} expire {fmtDate(wallet.expiring_soon.expires_at)}
          </span>
        )}
        <span className="text-muted">· {PLAN_NAME[ents.plan_key as Tier] ?? ents.plan_key} plan</span>
        {tone !== "normal" && <span className="sr-only">({tone === "red" ? "below 10%" : "below 25%"} of your grant)</span>}
        {depleted && <span className="text-muted">· {METRIC_COPY.scheduled_tracking_continues}</span>}
      </div>
      <div className="ml-auto">
        <Link href="/settings/billing">
          <Button size="sm">Top up</Button>
        </Link>
      </div>
    </section>
  );
}
