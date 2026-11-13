"use client";

import Link from "next/link";
import type { Entitlements, Wallet } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { creditTone, limitTone } from "@/lib/credits/escalation";
import { fmtDate, fmtInt } from "@/lib/format";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { entNumber } from "@/lib/session";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/**
 * Workspace health (FR-DASH-05): projects and prompts used/limit, the credit balance with its
 * expiring-soon detail, and the plan. Credits amber below 25% of the grant and red below 10%;
 * structural limits amber at 90% with a link to the add-on. The once-per-cycle notice of a crossing is the server's durable
 * `credits.threshold` notification (STORY-068, event key per cycle and tier), read by the notification centre: this strip keeps no
 * browser flag and notifies nothing itself (STORY-089 Health AC3).
 */
export function HealthStrip({ ents, wallet, projectsUsed, promptsUsed }: { ents: Entitlements; wallet: Wallet; projectsUsed: number; promptsUsed: number }) {
  const projectsLimit = entNumber(ents, "projects.max");
  const promptsLimit = entNumber(ents, "prompts.max_total");
  const grant = entNumber(ents, "credits.included_per_cycle");
  const tone = creditTone(wallet.available, grant);
  const depleted = wallet.available === 0;

  const limit = (label: string, used: number, max: number | null, addon: string) => {
    const t = limitTone(used, max);
    return (
      <div className="flex items-baseline gap-1.5">
        <span className="text-xs/inherit text-muted">{label}</span>
        <span className={cx("tnum text-title font-semibold", t === "amber" ? "text-warn" : "text-fg")}>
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
