"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { unwrap } from "@/lib/api/errors";
import { addAddon, listAddons, openBillingPortal, removeAddon } from "@/lib/api/settings";
import { startCheckout } from "@/lib/api/workspaces";
import { packReturn, PACK_RETURN_COPY } from "@/lib/billing/pack-return";
import { usePackReturnRefresh } from "@/lib/billing/use-pack-return-refresh";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { fmtInt } from "@/lib/format";
import { PLAN_NAME, planValue, TIERS, type EntitlementValue, type Tier } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { ent } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { Section } from "./SettingsShell";

/** The rows a buyer compares. Deferred keys and the unpublished fair-use ceiling never render (FR-CRD-19/20). */
const ROWS: [string, string][] = [
  ["price.monthly_usd", "Price per month (USD)"],
  ["projects.max", "Tracked projects"],
  ["prompts.max_per_project", "Prompts per project"],
  ["prompts.max_total", "Prompts in total"],
  ["engines.enabled", "Engines tracked"],
  ["scan.runs_per_cycle", "Scheduled scans per cycle"],
  ["scan.cadence", "Scan cadence"],
  ["credits.included_per_cycle", "Credits included per cycle"],
  ["tools.engine_set", "Engines in Tools"],
  ["seats.max", "Seats"],
  ["competitors.max_per_project", "Competitors per project"],
  ["exports.pdf_per_cycle", "PDF exports per cycle"],
  ["exports.csv", "CSV export"],
  ["share_links.enabled", "Client share links"],
  ["whitelabel.remove_branding", "Remove Nominara branding"],
  ["integrations.gsc", "Google Search Console"],
  ["api.keys_max", "API keys"],
  ["audit_log.export", "Audit log export"],
  ["sso.oidc", "SSO (OIDC) and SCIM"],
  ["retention.raw_captures_days", "Raw answers kept (days)"],
  ["residency.region_choice", "Data region"],
  ["sla.uptime", "Uptime SLA (%)"],
  ["support.response_target_hours", "Support response"],
];

const WORDS: Record<string, string> = { none_tools_only: "Tools only", "3_core": "3 core", all_6_plus_private: "All 6 + private", twice_weekly: "Twice weekly", daily_priority: "Daily (priority set)", hourly_priority: "Hourly (priority set)", "4_full_plus_26_priority": "4 full + 26 priority", "10_active": "10 active", "50_active": "50 active", us_or_eu: "US or EU", any_supported: "Any supported", "us-east-1": "US", "8_business_hours": "8 business hours", "1_24_7": "1 hour, 24/7", community: "Community" };

function show(v: EntitlementValue | undefined): string {
  if (v === undefined || v === null) return "—";
  if (v === true) return "✓";
  if (v === false) return "—";
  if (typeof v === "number") return Number.isInteger(v) ? fmtInt(v) : String(v);
  return WORDS[v] ?? v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** Plan & Add-ons (FR-SET-07): every limit for this workspace comes from GET /billing/entitlements. */
export function PlanSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, wallet } = useShell();
  const returned = packReturn(useSearchParams());
  usePackReturnRefresh({ state: returned, available: wallet.data?.available ?? null, refetch: wallet.refetch });
  const addons = useQuery({ queryKey: ["ws", ws ?? "", "addons"], queryFn: async () => unwrap(await listAddons()), enabled: !!ws });
  const current = (ents.data?.plan_key ?? "free") as Tier;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.entitlements(ws ?? "") });
    qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "addons"] });
    qc.invalidateQueries({ queryKey: qk.wallet(ws ?? "") });
  };
  const upgrade = useMutation({
    mutationFn: async (t: Tier) => unwrap(await startCheckout(t)),
    onSuccess: (r) => {
      // Real hosted Checkout (absolute URL): the plan changes once the webhook lands, so leave the app for it.
      if (/^https?:\/\//.test(r.checkout_url)) {
        window.location.assign(r.checkout_url);
        return;
      }
      refresh();
      qc.invalidateQueries({ queryKey: qk.workspaces() });
      push({ title: "Plan changed", body: "New limits apply now; included credits are topped up pro rata." });
    },
    onError: (e: Error) => push({ title: "Couldn't change the plan", body: e.message, tone: "critical" }),
  });
  const portal = useMutation({ mutationFn: async () => unwrap(await openBillingPortal()), onSuccess: (r) => window.open(r.portal_url, "_blank", "noopener") });
  const add = useMutation({ mutationFn: async (k: "extra_project" | "extra_seat") => unwrap(await addAddon(k)), onSuccess: refresh, onError: (e: Error) => push({ title: "Couldn't add it", body: e.message, tone: "critical" }) });
  const remove = useMutation({ mutationFn: async (k: "extra_project" | "extra_seat") => unwrap(await removeAddon(k)), onSuccess: refresh });
  const live = (key: string) => (ents.data?.entitlements as Record<string, { live: boolean }> | undefined)?.[key]?.live !== false;
  const rows = ROWS.filter(([k]) => live(k));

  return (
    <>
      {returned && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-[13px] text-fg-2">
          <Icon name="info" size={14} className="shrink-0" />
          {returned === "success" ? PACK_RETURN_COPY.success : PACK_RETURN_COPY.cancel}
        </p>
      )}
      <Section
        title={`You're on ${PLAN_NAME[current]}`}
        subtitle={`Scheduled tracking is always included at 0 credits. ${METRIC_COPY.scheduled_tracking_continues}`}
        actions={
          <Button size="sm" onClick={() => portal.mutate()}>
            Manage subscription <Icon name="external" size={12} />
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead className="border-b border-line text-left text-[12px]">
              <tr>
                <th className="py-2 font-medium text-muted" />
                <th className="bg-primary-soft/50 px-3 py-2 font-semibold text-primary-ink">Yours</th>
                {TIERS.map((t) => (
                  <th key={t} className={cx("px-3 py-2 font-semibold", t === current ? "text-primary-ink" : "text-fg")}>
                    {PLAN_NAME[t]}
                    {t === current && <span className="ml-1 text-[11px] font-normal">(current)</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {rows.map(([k, label]) => (
                <tr key={k}>
                  <td className="py-1.5 pr-3 text-fg-2">{label}</td>
                  <td className="bg-primary-soft/30 px-3 py-1.5 font-medium text-fg">{show(ent(ents.data, k))}</td>
                  {TIERS.map((t) => (
                    <td key={t} className={cx("px-3 py-1.5", t === current ? "font-medium text-fg" : "text-fg-2")}>
                      {show(planValue(t, k))}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td />
                <td className="bg-primary-soft/30" />
                {TIERS.map((t) => (
                  <td key={t} className="px-3 py-2">
                    {TIERS.indexOf(t) > TIERS.indexOf(current) && t !== "enterprise" && (
                      <Button size="sm" variant="primary" onClick={() => upgrade.mutate(t)} disabled={upgrade.isPending}>
                        Upgrade
                      </Button>
                    )}
                    {t === "enterprise" && current !== "enterprise" && <a href="mailto:sales@nominara.com" className="text-[12px] font-medium text-primary-ink hover:underline">Talk to us</a>}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] text-muted">Downgrades take effect at the end of your cycle; nothing is deleted — anything over the new limits is paused, and you choose what. USD only.</p>
      </Section>

      <Section title="Add-ons" subtitle="Billed monthly and pro-rated on your next invoice">
        <div id="addons" className="grid gap-3 md:grid-cols-2">
          {(addons.data ?? []).map((a) => {
            const allowed = a.key === "extra_project" ? ent(ents.data, "projects.addon_allowed") === true : ent(ents.data, "seats.addon_allowed") === true;
            return (
              <div key={a.key} className="flex items-center gap-3 rounded-md border border-line px-3 py-3 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg">{a.key === "extra_project" ? "Extra project" : "Extra seat"}</p>
                  <p className="text-[12px] text-fg-2">
                    {a.grants} · ${a.monthly_usd}/month
                  </p>
                  {!allowed && <p className="text-[12px] text-muted">Not available on {PLAN_NAME[current]}.</p>}
                </div>
                <span className="tnum text-fg">× {a.quantity}</span>
                <Button size="sm" variant="ghost" onClick={() => remove.mutate(a.key)} disabled={a.quantity === 0 || remove.isPending} aria-label={`Remove one ${a.key}`}>
                  −
                </Button>
                <Button size="sm" onClick={() => add.mutate(a.key)} disabled={!allowed || add.isPending}>
                  Add
                </Button>
              </div>
            );
          })}
        </div>
      </Section>
    </>
  );
}
