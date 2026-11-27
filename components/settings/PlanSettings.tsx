"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AddonChange, AddonKind, PlanChangeResult } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getPublicPlans } from "@/lib/api/plans";
import { addAddon, cancelPlanChange, getSubscription, listAddons, openBillingPortal, removeAddon } from "@/lib/api/settings";
import { startCheckout } from "@/lib/api/workspaces";
import { CHECKOUT_RETURN_COPY, PLAN_CHANGE_COPY, ADDON_COPY } from "@/lib/copy/metrics";
import { parseCheckoutReturn, rememberCheckout } from "@/lib/billing/checkout-return";
import { checkoutTarget, packReturn, PACK_RETURN_COPY } from "@/lib/billing/pack-return";
import { blockedBy, confirmSignal, fmtChangeDate, planChangeMode, refusalOf, tierControls } from "@/lib/billing/plan-change";
import { PLAN_ROWS } from "@/lib/billing/plan-rows";
import { useCheckoutReturn } from "@/lib/billing/use-checkout-return";
import { usePlanChangeConfirm } from "@/lib/billing/use-plan-change-confirm";
import { usePackReturnRefresh } from "@/lib/billing/use-pack-return-refresh";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { fmtInt, fmtUtc } from "@/lib/format";
import { useCan } from "@/lib/permissions/useCan";
import { freshnessFor } from "@/lib/plans/freshness";
import { publicValue, publishedRows } from "@/lib/plans/public";
import { PLAN_NAME, TIERS, type EntitlementValue, type Tier } from "@/lib/plans/snapshot";
import { qk, STALE } from "@/lib/query/keys";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { DowngradeKeepChoice } from "./DowngradeKeepChoice";
import { PlanChangeDialog } from "./PlanChangeDialog";
import { Section } from "./SettingsShell";

const ADDON_KINDS: AddonKind[] = ["extra_project", "extra_seat"];
/** HTTP status compared to a refusal; not a limit. */
const HTTP_FORBIDDEN = 403;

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
  const canWrite = useCan("billing:write");
  const canRead = useCan("billing:read");
  const timeZone = useWorkspaceTimezone();
  const router = useRouter();
  const search = useSearchParams();
  const returned = packReturn(search);
  const checkoutReturn = parseCheckoutReturn(search);
  usePackReturnRefresh({ state: returned, available: wallet.data?.available ?? null, refetch: wallet.refetch });
  const checkout = useCheckoutReturn({ state: checkoutReturn, ws: ws ?? null, version: ents.data?.entitlement_version, refetch: ents.refetch });
  const addons = useQuery({ queryKey: ["ws", ws ?? "", "addons"], queryFn: async () => unwrap(await listAddons()), enabled: !!ws });
  // Never default to "free": an entitlements read that is loading or failed says so instead of misreporting the plan.
  const current = ents.data ? (ents.data.plan_key as Tier) : null;
  // A paid workspace's subscription decides whether the plan moves in-app (Stripe) or through hosted Checkout (anything else).
  // It needs billing:read, which manager, analyst and viewer lack: for them it is never asked (and a 403 is "denied", not "failed").
  const paid = current !== null && current !== "free" && current !== "enterprise";
  const sub = useQuery({ queryKey: qk.subscription(ws ?? ""), queryFn: async () => unwrap(await getSubscription()), enabled: !!ws && paid && canRead.allowed });
  const readDenied = (!canRead.allowed && !canRead.pending) || (sub.error instanceof ApiError && sub.error.status === HTTP_FORBIDDEN);
  const mode = current ? planChangeMode(current, sub.data, readDenied) : "checkout";
  // The control a caller may not use is disabled with the reason of whichever permission is missing.
  const gate = !canWrite.allowed ? canWrite : canRead;
  const noAccess = mode === "denied" && gate.allowed;
  const locked = !gate.allowed || mode === "denied";
  const reasonRef = !gate.allowed ? reasonId(gate, "plan-change-reason") : noAccess ? "plan-change-reason" : undefined;
  // Checkout and the billing portal need billing:write alone (STORY-019 AC1); its reason is the one rendered under the table.
  const writeRef = reasonId(canWrite, "plan-change-reason");
  const pending = sub.data?.pending_plan_change ?? null;
  const blocked = mode === "change" ? blockedBy(sub.data) : null;
  const downgradePending = pending?.direction === "downgrade";
  const [dialog, setDialog] = useState<{ target: Tier | null; open: boolean }>({ target: null, open: false });
  const [started, setStarted] = useState<{ direction: "upgrade" | "downgrade"; target: Tier; baseline: number } | null>(null);
  const [cancelNote, setCancelNote] = useState<string | null>(null);
  // STORY-077 D2: the keep choice for the scheduled downgrade.
  const [keepOpen, setKeepOpen] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.subscription(ws ?? "") });
    qc.invalidateQueries({ queryKey: qk.entitlements(ws ?? "") });
    qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "addons"] });
    qc.invalidateQueries({ queryKey: qk.wallet(ws ?? "") });
  };
  // The plan changes when the verified webhook lands, never at the click: leave for hosted Checkout, and read the
  // result on the return page (?checkout=success|cancel) by polling the entitlements.
  useEffect(() => {
    if (checkout !== "landed") return;
    qc.invalidateQueries({ queryKey: qk.workspaces() });
    qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "addons"] });
    qc.invalidateQueries({ queryKey: qk.wallet(ws ?? "") });
  }, [checkout, qc, ws]);
  // The plan changes when billing confirms it. Poll (same interval and bound as the checkout return) until the server shows it.
  // TanStack's refetch is referentially stable, so the poll's interval is not restarted by every render.
  const refetchEnts = ents.refetch;
  const refetchSub = sub.refetch;
  const pollRefetch = useCallback(() => Promise.all([refetchEnts(), refetchSub()]), [refetchEnts, refetchSub]);
  // After a reload the 202's state is gone, but an upgrade the server still reports as pending is polled the same way, bounded the same.
  const pendingDirection = pending?.direction;
  const pendingTarget = pending?.target_plan_key;
  const reload = useMemo(() => (pendingDirection === "upgrade" && pendingTarget ? { direction: "upgrade" as const, target: pendingTarget as Tier, baseline: 0 } : null), [pendingDirection, pendingTarget]);
  const active = started ?? reload;
  const confirm = usePlanChangeConfirm({ started: active, signal: active ? confirmSignal(active.direction, active.target, ents.data?.plan_key, sub.data) : undefined, refetch: pollRefetch });
  useEffect(() => {
    if (confirm !== "landed") return;
    qc.invalidateQueries({ queryKey: qk.subscription(ws ?? "") });
    qc.invalidateQueries({ queryKey: qk.workspaces() });
    qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "addons"] });
    qc.invalidateQueries({ queryKey: qk.wallet(ws ?? "") });
  }, [confirm, qc, ws]);
  const openChange = (t: Tier) => {
    setStarted(null);
    setCancelNote(null);
    setDialog({ target: t, open: true });
  };
  const onChangeRequested = (r: PlanChangeResult) => {
    setStarted({ direction: r.direction, target: r.target_plan_key as Tier, baseline: 0 });
    refresh();
  };
  const cancelChange = useMutation({
    mutationFn: async () => unwrap(await cancelPlanChange()),
    onSuccess: () => {
      setCancelNote(null);
      setStarted(null);
      refresh();
      push({ title: PLAN_CHANGE_COPY.cancelledToast });
    },
    onError: (e: Error) => {
      const r = refusalOf(e);
      if (r.kind === "already_effective" || r.kind === "not_pending") {
        // The server's answer is the truth: say what it said and re-read the plan.
        setCancelNote(PLAN_CHANGE_COPY.refusals[r.kind]);
        refresh();
        void ents.refetch();
      } else push({ title: "Couldn't cancel the change", body: r.kind === "other" ? r.message : r.kind === "exceeds" ? PLAN_CHANGE_COPY.overUnknown : r.kind === "plan_change_pending" ? PLAN_CHANGE_COPY.refusals.plan_change_unresolved : PLAN_CHANGE_COPY.refusals[r.kind], tone: "critical" });
    },
  });
  const upgrade = useMutation({
    mutationFn: async (t: Tier) => unwrap(await startCheckout(t)),
    onSuccess: (r) => {
      const target = checkoutTarget(r.checkout_url);
      if (target.kind === "refused") {
        push({ title: "Couldn't open the payment page", body: PACK_RETURN_COPY.refused, tone: "critical" });
        return;
      }
      if (ws && ents.data) rememberCheckout(sessionStorage, { ws, version: ents.data.entitlement_version, at: Date.now() });
      if (target.kind === "hosted") window.location.assign(target.url);
      else router.push(target.path);
    },
    onError: (e: Error) => push({ title: "Couldn't change the plan", body: e.message, tone: "critical" }),
  });
  const portal = useMutation({ mutationFn: async () => unwrap(await openBillingPortal()), onSuccess: (r) => window.open(r.portal_url, "_blank", "noopener") });
  // 202 pending: billing changes the add-on and the webhook reconciles it, so the list below moves only then.
  const [requested, setRequested] = useState<Partial<Record<AddonKind, AddonChange>>>({});
  // The list is the purchasable catalog (a kind not held is listed at quantity 0).
  const entry = (k: AddonKind) => addons.data?.find((a) => a.kind === k);
  const noteRequest = (r: AddonChange) => {
    setRequested((prev) => ({ ...prev, [r.kind]: r }));
    refresh();
    push({ title: r.quantity_requested === 0 ? "Removal scheduled" : "Add-on change requested", body: r.effective === "period_end" ? "It takes effect at the end of this billing period." : "It applies as soon as billing confirms it." });
  };
  // POST adds: `quantity` is the units to add, so one click on Add sends 1 whatever is held.
  const add = useMutation({ mutationFn: async (k: AddonKind) => unwrap(await addAddon(k, 1)), onSuccess: noteRequest, onError: (e: Error) => push({ title: "Couldn't add it", body: e.message, tone: "critical" }) });
  const remove = useMutation({ mutationFn: async (k: AddonKind) => unwrap(await removeAddon(k)), onSuccess: noteRequest, onError: (e: Error) => push({ title: "Couldn't remove it", body: e.message, tone: "critical" }) });
  const live = (key: string) => (ents.data?.entitlements as Record<string, { live: boolean }> | undefined)?.[key]?.live !== false;
  // STORY-103 AC8: the comparison is the API's published body (GET /v1/public/plans), not a bundled copy. A key it does not
  // publish has no row. Global data, the same for every workspace; 5 minutes matches the endpoint's Cache-Control.
  const published = useQuery({ queryKey: qk.publicPlans(), queryFn: async () => unwrap(await getPublicPlans()), staleTime: STALE.publicPlans });
  const rows = published.data ? publishedRows(published.data, PLAN_ROWS.filter(([k]) => live(k))) : [];

  if (current === null) {
    return (
      <Section title="Your plan">
        {ents.isError ? (
          <div className="flex items-center gap-3 text-ui text-fg-2">
            <span>We couldn’t load your plan.</span>
            <Button size="sm" onClick={() => ents.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" className="text-ui text-fg-2">
            Loading your plan…
          </p>
        )}
      </Section>
    );
  }

  const controls = tierControls(current, mode, blocked);
  // A plain function, not a component: a component declared here would remount (and drop focus) on every render.
  const tierControl = (t: Tier) => {
    const c = controls[t];
    const why = reasonRef ?? (c.kind === "change" && c.blocked ? "plan-change-blocked" : undefined);
    if (c.kind === "checkout")
      return (
        <Button size="sm" variant="primary" onClick={() => upgrade.mutate(t)} disabled={!canWrite.allowed || upgrade.isPending} aria-describedby={writeRef}>
          Upgrade
        </Button>
      );
    if (c.kind === "talk") return <a href="mailto:sales@nominara.com" className="text-xs/inherit font-medium text-primary-ink hover:underline">Talk to us</a>;
    if (c.kind === "portal_cancel")
      return (
        <Button size="sm" onClick={() => portal.mutate()} disabled={locked || portal.isPending} aria-describedby={reasonRef}>
          {PLAN_CHANGE_COPY.cancelInPortal}
        </Button>
      );
    if (c.kind === "change") {
      const label = c.direction === "upgrade" ? "Upgrade" : "Downgrade";
      return (
        <Button size="sm" variant={c.direction === "upgrade" ? "primary" : "secondary"} onClick={() => openChange(t)} disabled={locked || c.blocked !== null} aria-label={`${label} to ${PLAN_NAME[t]}`} aria-describedby={why}>
          {label}
        </Button>
      );
    }
    return null;
  };

  return (
    <>
      {pending && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg bg-canvas px-3.5 py-2.5 text-ui">
          <Icon name="info" size={14} className="shrink-0" />
          {pending.direction === "downgrade" ? (
            <>
              <span className="min-w-0 flex-1">
                <span className="font-medium text-fg" title={pending.effective_at ? fmtUtc(pending.effective_at) : undefined}>
                  {PLAN_CHANGE_COPY.bannerDowngrade(PLAN_NAME[pending.target_plan_key as Tier] ?? pending.target_plan_key, fmtChangeDate(pending.effective_at, timeZone))}
                </span>{" "}
                <span className="text-fg-2">{PLAN_CHANGE_COPY.bannerDowngradeNote}</span>
              </span>
              <Button size="sm" onClick={() => setKeepOpen(true)} disabled={locked || cancelChange.isPending} aria-describedby={reasonRef}>
                {PLAN_CHANGE_COPY.chooseKeep}
              </Button>
              <Button size="sm" onClick={() => cancelChange.mutate()} disabled={locked || cancelChange.isPending} aria-describedby={reasonRef}>
                {PLAN_CHANGE_COPY.cancelScheduled}
              </Button>
            </>
          ) : (
            <span className="min-w-0 flex-1 text-fg-2">{PLAN_CHANGE_COPY.bannerUpgrade(PLAN_NAME[pending.target_plan_key as Tier] ?? pending.target_plan_key)}</span>
          )}
        </div>
      )}
      {cancelNote && (
        <p role="alert" className="flex items-center gap-2 rounded-lg bg-canvas px-3.5 py-2.5 text-ui text-fg">
          <Icon name="info" size={14} className="shrink-0" />
          {cancelNote}
        </p>
      )}
      {started && confirm && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-canvas px-3.5 py-2.5 text-ui text-fg-2">
          <Icon name={confirm === "landed" ? "check" : "info"} size={14} className="shrink-0" />
          {confirm === "confirming"
            ? PLAN_CHANGE_COPY.confirming
            : confirm === "slow"
              ? CHECKOUT_RETURN_COPY.slow
              : started.direction === "upgrade"
                ? CHECKOUT_RETURN_COPY.landed
                : PLAN_CHANGE_COPY.landedDowngrade(PLAN_NAME[started.target], fmtChangeDate(pending?.effective_at, timeZone) ?? "")}
        </p>
      )}
      {(checkout || checkoutReturn === "cancel") && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-canvas px-3.5 py-2.5 text-ui text-fg-2">
          <Icon name={checkout === "landed" ? "check" : "info"} size={14} className="shrink-0" />
          {checkout ? CHECKOUT_RETURN_COPY[checkout] : CHECKOUT_RETURN_COPY.cancel}
        </p>
      )}
      {returned && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-canvas px-3.5 py-2.5 text-ui text-fg-2">
          <Icon name="info" size={14} className="shrink-0" />
          {returned === "success" ? PACK_RETURN_COPY.success : PACK_RETURN_COPY.cancel}
        </p>
      )}
      <Section
        flush
        title={`You're on ${PLAN_NAME[current]}`}
        subtitle={`Scheduled tracking is always included at 0 credits. ${METRIC_COPY.scheduled_tracking_continues}`}
        actions={
          <Button size="sm" onClick={() => portal.mutate()} disabled={!canWrite.allowed || portal.isPending} aria-describedby={writeRef}>
            Manage subscription <Icon name="external" size={12} />
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-205 text-ui">
            <thead className="bg-canvas text-left text-ui">
              <tr>
                <th scope="col" className="py-3 pr-3 pl-5 font-mono text-2xs font-medium tracking-widest text-muted uppercase">Resolved for this workspace</th>
                <th scope="col" className="border-t-[3px] border-primary bg-primary-soft/50 px-3 py-3 font-semibold text-primary-ink">Yours</th>
                {TIERS.map((t) => (
                  <th scope="col" key={t} className={cx("border-t-[3px] px-3 py-3 font-semibold", t === current ? "border-primary text-primary-ink" : "border-transparent text-fg")}>
                    {PLAN_NAME[t]}
                    {t === current && <span className="ml-1 text-2xs font-normal">(current)</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {published.data && rows.map(([k, label]) => (
                <tr key={k}>
                  <td className="py-2.5 pr-3 pl-5 text-fg-2">{label}</td>
                  <td className="bg-primary-soft/30 px-3 py-2.5 font-medium text-fg">{show(ent(ents.data, k))}</td>
                  {TIERS.map((t) => (
                    <td key={t} className={cx("px-3 py-2.5", t === current ? "font-medium text-fg" : "text-fg-2")}>
                      {show(publicValue(published.data!, t, k))}
                    </td>
                  ))}
                </tr>
              ))}
              {published.data &&
                published.data.engines.map((e) => (
                  <tr key={e.engine_key} data-freshness-row={e.engine_key}>
                    <td className="py-2.5 pr-3 pl-5 text-fg-2">{e.display_name} freshness</td>
                    <td className="bg-primary-soft/30 px-3 py-2.5 font-medium text-fg" title={freshnessFor(e, current).detail ?? undefined}>{freshnessFor(e, current).label}</td>
                    {TIERS.map((t) => (
                      <td key={t} className={cx("px-3 py-2.5", t === current ? "font-medium text-fg" : "text-fg-2")} title={freshnessFor(e, t).detail ?? undefined}>
                        {freshnessFor(e, t).label}
                      </td>
                    ))}
                  </tr>
                ))}
              <tr>
                <td />
                <td className="bg-primary-soft/30" />
                {TIERS.map((t) => (
                  <td key={t} className="px-3 py-3">
                    {tierControl(t)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          {published.isPending && <Skeleton className="m-5 h-60 w-auto" />}
          {published.isError && (
            <div role="alert" className="m-5 flex items-center gap-3 text-ui text-fg-2">
              <span>We couldn’t load the plan comparison.</span>
              <Button size="sm" onClick={() => published.refetch()}>
                Try again
              </Button>
            </div>
          )}
        </div>
        <PermissionReason id="plan-change-reason" can={gate} className="mt-2 block px-5" />
        {noAccess && (
          <span id="plan-change-reason" className="mt-2 block px-5 text-2xs text-muted">
            {PLAN_CHANGE_COPY.noBillingAccess}
          </span>
        )}
        {blocked && (
          <p id="plan-change-blocked" className="mt-2 px-5 text-xs/inherit text-muted">
            {blocked === "plan_change_pending" ? PLAN_CHANGE_COPY.blockedPending : PLAN_CHANGE_COPY.blockedCancelling}
          </p>
        )}
        {mode === "unknown" && !canRead.pending && (
          <p role="status" className="mt-2 flex items-center gap-3 px-5 text-xs/inherit text-muted">
            {sub.isError ? PLAN_CHANGE_COPY.checkFailed : PLAN_CHANGE_COPY.checking}
            {sub.isError && (
              <Button size="sm" onClick={() => sub.refetch()}>
                {PLAN_CHANGE_COPY.retry}
              </Button>
            )}
          </p>
        )}
        <p className="px-5 py-3 text-xs/inherit text-muted">{PLAN_CHANGE_COPY.footnote}</p>
      </Section>

      <Section title="Add-ons" subtitle="Billed monthly and pro-rated on your next invoice">
        <div id="addons" className="grid gap-3 md:grid-cols-2">
          {ADDON_KINDS.map((kind) => {
            const a = entry(kind);
            const qty = a?.quantity ?? 0;
            const allowed = a?.purchasable === true;
            const req = requested[kind];
            const waiting = req && (req.quantity_requested === 0 ? qty > 0 : req.quantity_requested > qty);
            return (
              <div key={kind} className="flex items-center gap-3 rounded-lg border border-line px-4 py-3.5 text-ui">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg">{a?.display_name ?? (kind === "extra_project" ? "Extra project" : "Extra seat")}</p>
                  <p className="text-xs/inherit text-fg-2">{a ? `${a.grant.statement}${a.grant.prompt_slots > 0 && !/prompt slot/i.test(a.grant.statement) ? ` ${ADDON_COPY.promptSlotGrant(a.grant.prompt_slots)}` : ""} · $${a.unit_price_usd}/month` : addons.isError ? "The price couldn’t be loaded." : "Loading the price…"}</p>
                  {a && !allowed && <p className="text-xs/inherit text-muted">Not available on {PLAN_NAME[current]}.</p>}
                  {downgradePending && <p className="text-xs/inherit text-muted">{PLAN_CHANGE_COPY.blockedPending}</p>}
                  {waiting && (
                    <p role="status" className="text-xs/inherit text-muted">
                      {req.quantity_requested === 0 ? "Removal scheduled for the end of this billing period." : "Change requested. It shows here once billing confirms it."}
                    </p>
                  )}
                </div>
                <span className="tnum font-mono text-fg">× {qty}</span>
                <Button size="sm" variant="ghost" onClick={() => remove.mutate(kind)} disabled={!canWrite.allowed || qty === 0 || remove.isPending || waiting === true || downgradePending} aria-describedby={reasonId(canWrite, "addon-perm-reason")} aria-label={`Remove all ${kind === "extra_project" ? "extra projects" : "extra seats"} at the end of the billing period`}>
                  Remove
                </Button>
                <Button size="sm" onClick={() => add.mutate(kind)} disabled={!canWrite.allowed || !allowed || add.isPending || waiting === true || downgradePending} aria-describedby={reasonId(canWrite, "addon-perm-reason")} aria-label={`Add one ${kind === "extra_project" ? "extra project" : "extra seat"}`}>
                  Add
                </Button>
              </div>
            );
          })}
        </div>
        <PermissionReason id="addon-perm-reason" can={canWrite} className="mt-2 block" />
      </Section>

      {downgradePending && <DowngradeKeepChoice open={keepOpen} onOpenChange={setKeepOpen} timeZone={timeZone} />}
      {ws && <PlanChangeDialog ws={ws} open={dialog.open} target={dialog.target} current={current} timeZone={timeZone} onOpenChange={(open) => setDialog((d) => ({ ...d, open }))} onRequested={onChangeRequested} cancellable={downgradePending} onOpenPortal={() => portal.mutate()} />}
    </>
  );
}
