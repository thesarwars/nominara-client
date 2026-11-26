"use client";

import Link from "next/link";
import type { Entitlements, Wallet } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { creditTone, limitTone } from "@/lib/credits/escalation";
import { fmtDate, fmtInt } from "@/lib/format";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { entNumber } from "@/lib/session";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/**
 * Workspace health (FR-DASH-05): projects and prompts used/limit, the credit balance with its
 * expiring-soon detail, and the plan. Credits amber below 25% of the grant and red below 10%;
 * structural limits amber at 90% with a link to the add-on. The once-per-cycle notice of a crossing is the server's durable
 * `credits.threshold` notification (STORY-068, event key per cycle and tier), read by the notification centre: this strip keeps no
 * browser flag and notifies nothing itself (STORY-089 Health AC3).
 * Navy-coral layout (decision 113): one card, four columns, each a mono letter-spaced label over a figure, a bar and one note line.
 */
export function HealthStrip({ ents, wallet, projectsUsed, promptsUsed }: { ents: Entitlements; wallet: Wallet; projectsUsed: number; promptsUsed: number }) {
  const projectsLimit = entNumber(ents, "projects.max");
  const promptsLimit = entNumber(ents, "prompts.max_total");
  const grant = entNumber(ents, "credits.included_per_cycle");
  const tone = creditTone(wallet.available, grant);
  const depleted = wallet.available === 0;

  const label = "font-mono text-2xs tracking-widest text-muted uppercase";
  const cell = "flex flex-col gap-2 border-line px-5 py-4 not-last:border-b sm:not-last:border-r sm:not-last:border-b-0";
  const bar = (used: number, max: number | null, tint: string) => (
    <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-surface-2">
      {max !== null && max > 0 && <div className={cx("h-full rounded-full", tint)} style={{ width: `${Math.min(100, Math.round((used / max) * 100))}%` }} />}
    </div>
  );

  const limit = (name: string, used: number, max: number | null, addon: string) => {
    const t = limitTone(used, max);
    return (
      <div className={cell}>
        <span className={label}>{name}</span>
        <div className="flex items-baseline gap-1.5">
          <span className={cx("tnum text-figure leading-none font-semibold", t === "amber" ? "text-warn" : "text-fg")}>{fmtInt(used)}</span>{" "}
          <span className="tnum text-ui text-muted">of {max === null ? "unlimited" : fmtInt(max)}</span>
        </div>
        {bar(used, max, t === "amber" ? "bg-warn" : "bg-primary")}
        <div className="flex flex-wrap items-center gap-x-2 text-xs/inherit">
          {max !== null && <span className={t === "amber" ? "text-warn" : "text-muted"}>{fmtInt(Math.max(0, max - used))} {max - used === 1 ? "slot" : "slots"} free</span>}
          {t === "amber" && (
            <Link href={`/settings/billing?addon=${addon}`} className="font-medium text-warn underline">
              add more
            </Link>
          )}
        </div>
      </div>
    );
  };

  const toneText = tone === "red" ? "text-critical" : tone === "amber" ? "text-warn" : "text-fg";
  const link = "inline-flex h-8 items-center justify-center rounded-md px-3 text-ui font-semibold whitespace-nowrap";

  return (
    <section aria-label="Workspace health" className="grid grid-cols-1 rounded-lg border border-line bg-surface sm:grid-cols-2 xl:grid-cols-4">
      {limit("Projects", projectsUsed, projectsLimit, "extra_project")}
      {limit("Prompt slots", promptsUsed, promptsLimit, "extra_project")}
      <div className={cell}>
        <span className={label}>Credits</span>
        <div className="flex flex-wrap items-baseline gap-1.5">
          <Icon name="credit" size={14} className={tone === "normal" ? "self-center text-primary" : cx("self-center", toneText)} />
          <span className={cx("tnum text-figure leading-none font-semibold", toneText)}>{fmtInt(wallet.available)}</span>
          <span className="text-ui text-muted">available</span>
        </div>
        {bar(wallet.available, grant, tone === "red" ? "bg-critical" : tone === "amber" ? "bg-warn" : "bg-primary")}
        <div className="flex flex-wrap items-center gap-x-2 text-xs/inherit text-muted">
          {wallet.expiring_soon && (
            <span className="tnum">
              {fmtInt(wallet.expiring_soon.credits)} expire {fmtDate(wallet.expiring_soon.expires_at)}
            </span>
          )}
          {wallet.reserved > 0 && <span className="tnum">{fmtInt(wallet.reserved)} reserved</span>}
          {tone !== "normal" && <span className="sr-only">({tone === "red" ? "below 10%" : "below 25%"} of your grant)</span>}
          {depleted && <span>{METRIC_COPY.scheduled_tracking_continues}</span>}
        </div>
      </div>
      <div className={cell}>
        <span className={label}>Plan</span>
        <span className="text-figure leading-none font-semibold text-fg">{PLAN_NAME[ents.plan_key as Tier] ?? ents.plan_key}</span>
        {wallet.cycle_end && <span className="tnum text-xs/inherit text-muted">Credit cycle ends {fmtDate(wallet.cycle_end)}</span>}
        <div className="mt-0.5 flex flex-wrap gap-2">
          <Link href="/settings/billing" className={cx(link, "bg-primary text-on-primary hover:bg-primary-hover")}>
            Top up
          </Link>
          <Link href="/settings/plan" className={cx(link, "border border-line-strong bg-surface text-fg hover:bg-surface-2")}>
            Plan &amp; add-ons
          </Link>
        </div>
      </div>
    </section>
  );
}
