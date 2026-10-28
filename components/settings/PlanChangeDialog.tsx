"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { PlanChangePreview, PlanChangeResult, PlanQuote } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { changePlan, previewPlanChange } from "@/lib/api/settings";
import { entitlementLabel } from "@/lib/billing/plan-rows";
import { fmtChangeDate, fmtMoney, newPlanChangeKey, pausedPromptTotal, previewView, refusalOf, type InformationalExcess, type Refusal, type StructuralExcess } from "@/lib/billing/plan-change";
import { PLAN_CHANGE_COPY as COPY, RETENTION_COPY } from "@/lib/copy/metrics";
import { fmtInt, fmtUtc } from "@/lib/format";
import { PLAN_NAME, TIERS, type Tier } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Overlay";

const ADDON_NOUN = { extra_project: "extra project", extra_seat: "extra seat" } as const;
/** Refusals the dialog resolves with the billing portal. */
const PORTAL_REFUSALS: readonly Refusal["kind"][] = ["past_due", "cancellation_pending", "payment_failed", "cancel_in_portal"];

/**
 * The confirmation for an in-app plan change (STORY-184). It opens on a preview (a POST that charges nothing), shows exactly what
 * will happen, and only then offers the confirm. The plan does not change here: a 202 means billing was asked, and the page
 * waits for billing to confirm.
 */
export function PlanChangeDialog({
  ws,
  open,
  target,
  current,
  timeZone,
  onOpenChange,
  onRequested,
  onOpenPortal,
  cancellable,
}: {
  ws: string;
  open: boolean;
  target: Tier | null;
  current: Tier;
  timeZone: string;
  onOpenChange: (open: boolean) => void;
  onRequested: (result: PlanChangeResult) => void;
  onOpenPortal: () => void;
  /** A scheduled downgrade is known to be pending, so "cancel it first" is true advice; otherwise a pending change is just being confirmed. */
  cancellable: boolean;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  // While a change is in flight the dialog cannot be closed: a card charge's outcome (declined, price changed) must be seen.
  const [busy, setBusy] = useState(false);
  if (!target) return null;
  const upgrading = TIERS.indexOf(target) > TIERS.indexOf(current);
  return (
    <Modal open={open} onOpenChange={(o) => (busy && !o ? undefined : onOpenChange(o))} fallbackFocus={() => document.querySelector<HTMLElement>("[data-section-heading]")} title={upgrading ? COPY.upgradeTitle(PLAN_NAME[target]) : COPY.downgradeTitle(PLAN_NAME[target])} initialFocus={cancelRef}>
      {/* Mounted per opening, so a reopened dialog is a new confirmation: a new preview and a new idempotency key. */}
      <Body ws={ws} target={target} current={current} timeZone={timeZone} cancelRef={cancelRef} close={() => onOpenChange(false)} cancellable={cancellable} onBusy={setBusy} onRequested={onRequested} onOpenPortal={onOpenPortal} />
    </Modal>
  );
}

function Body({ ws, target, current, timeZone, cancelRef, close, onRequested, onOpenPortal, cancellable, onBusy }: { cancellable: boolean; onBusy: (b: boolean) => void; ws: string; target: Tier; current: Tier; timeZone: string; cancelRef: RefObject<HTMLButtonElement | null>; close: () => void; onRequested: (r: PlanChangeResult) => void; onOpenPortal: () => void }) {
  const [attempt, setAttempt] = useState(0);
  // The preview is a POST (audited, rate limited): never refetched behind the operator's back.
  const preview = useQuery({
    queryKey: qk.planChangePreview(ws, target, attempt),
    queryFn: async () => unwrap(await previewPlanChange(target)),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // ONE idempotency key per preview shown, reused by every retry of its confirmation. A new preview is a new confirmation.
  const [minted, setMinted] = useState<{ for: PlanChangePreview; key: string } | null>(null);
  if (preview.data && minted?.for !== preview.data) setMinted({ for: preview.data, key: newPlanChangeKey() });
  const change = useMutation({
    mutationFn: async (v: { quote: PlanQuote | null; key: string }) => unwrap(await changePlan(target, v.quote, v.key)),
    onSuccess: (r) => onRequested(r),
  });

  const busy = change.isPending;
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);

  const planName = PLAN_NAME[target];
  const view = preview.data ? previewView(preview.data) : null;
  const refusal: Refusal | null = preview.isError ? refusalOf(preview.error) : change.isError ? refusalOf(change.error) : null;
  const repreview = () => {
    change.reset();
    setAttempt((n) => n + 1);
  };
  const portal = refusal !== null && PORTAL_REFUSALS.includes(refusal.kind);

  if (change.isSuccess) {
    return (
      <>
        <p role="status" className="text-ui text-fg-2">
          {COPY.success}
        </p>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" autoFocus onClick={close}>
            {COPY.done}
          </Button>
        </div>
      </>
    );
  }

  // After a refusal that makes the preview wrong, its figures are not shown: a stale price is worse than none.
  const hideSummary = refusal?.kind === "quote_changed" || refusal?.kind === "exceeds";

  return (
    <div className="space-y-3 text-ui text-fg-2">
      {preview.isPending && (
        <p role="status" className="py-2">
          {COPY.previewing}
        </p>
      )}
      {view && !hideSummary && <Summary view={view} current={current} planName={planName} timeZone={timeZone} />}
      {refusal && <RefusalNote refusal={refusal} planName={planName} cancellable={cancellable} />}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button ref={cancelRef} key="cancel" onClick={close} disabled={busy}>
          {COPY.cancel}
        </Button>
        {portal && (
          <Button variant="primary" onClick={onOpenPortal}>
            {COPY.openPortal}
          </Button>
        )}
        {refusal?.kind === "quote_changed" && (
          <Button variant="primary" onClick={repreview}>
            {COPY.newPrice}
          </Button>
        )}
        {refusal?.kind === "other" && (
          <Button variant="primary" onClick={() => (change.isError && minted ? change.mutate(change.variables ?? { quote: null, key: minted.key }) : void preview.refetch())}>
            {COPY.retry}
          </Button>
        )}
        {!refusal && view?.kind === "partial" && <Button onClick={() => void preview.refetch()}>{COPY.retry}</Button>}
        {!refusal && view?.kind === "upgrade" && minted && (
          <Button variant="primary" disabled={change.isPending} onClick={() => change.mutate({ quote: view.quote, key: minted.key })}>
            {COPY.confirmUpgrade(fmtMoney(view.amount, view.currency), planName)}
          </Button>
        )}
        {!refusal && view?.kind === "downgrade" && minted && (
          <Button variant="primary" disabled={change.isPending} onClick={() => change.mutate({ quote: null, key: minted.key })}>
            {COPY.confirmDowngrade(planName)}
          </Button>
        )}
        {!refusal && view?.kind === "portal" && (
          <Button variant="primary" onClick={onOpenPortal}>
            {COPY.openPortal}
          </Button>
        )}
      </div>
    </div>
  );
}

function Summary({ view, current, planName, timeZone }: { view: ReturnType<typeof previewView>; current: Tier; planName: string; timeZone: string }) {
  if (view.kind === "partial") {
    return <p role="status">{view.missing === "quote" ? COPY.partialQuote : COPY.partialExcess}</p>;
  }
  if (view.kind === "portal") return <p>{COPY.refusals.cancel_in_portal}</p>;
  if (view.kind === "upgrade") {
    return (
      <div className="space-y-2">
        <p>
          <span className="text-fg-2">{COPY.chargedNow}</span>
          <span className="tnum mt-0.5 block text-lg/inherit font-semibold text-fg">{fmtMoney(view.amount, view.currency)}</span>
        </p>
        <p className="text-muted">{COPY.proratedNote}</p>
        {view.estimate && (
          <>
            <p>{COPY.creditEstimate(fmtInt(view.estimate.topUp))}</p>
            <p>{COPY.nextCycle(fmtInt(view.estimate.nextCycle))}</p>
          </>
        )}
      </div>
    );
  }
  const date = fmtChangeDate(view.effectiveAt, timeZone);
  return (
    <div className="space-y-3">
      <p title={view.effectiveAt ? fmtUtc(view.effectiveAt) : undefined}>{date ? COPY.effectiveOn(PLAN_NAME[current], date) : COPY.effectivePeriodEnd(PLAN_NAME[current])}</p>
      {view.kind === "blocked" && <Over planName={planName} blocking={view.blocking} />}
      {view.paused.length > 0 && <Paused planName={planName} paused={view.paused} />}
      {view.lost.length > 0 && (
        <div>
          <p className="font-medium text-fg">{COPY.lostHeading}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {view.lost.map((x, i) => (
              <li key={i}>{lostText(x)}</li>
            ))}
          </ul>
        </div>
      )}
      {view.lost.some((x) => x.kind === "retention_shortened") && <p>{RETENTION_COPY.behaviour}</p>}
      {view.creditsKept && <p>{COPY.purchasedKept}</p>}
      {view.kind === "blocked" && <p className="font-medium text-fg">{COPY.reduceFirst}</p>}
    </div>
  );
}

function Over({ planName, blocking }: { planName: string; blocking: StructuralExcess[] }) {
  return (
    <div className="rounded-md border border-line bg-surface-2 p-3">
      <p className="font-medium text-fg">{COPY.overHeading(planName)}</p>
      <ul className="mt-1 space-y-1">
        {blocking.map((x, i) => (
          <li key={i}>
            {COPY.overRow(entitlementLabel(x.key), fmtInt(x.current), planName, fmtInt(x.limit), fmtInt(x.excess))}
            {x.items && x.items.length > 0 && <span className="block text-muted">{COPY.overProjects(x.items.map((p) => p.name).join(", "))}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** STORY-077 scenario 1: what the cut-over pauses, named exactly, with the promise that nothing is deleted. */
function Paused({ planName, paused }: { planName: string; paused: StructuralExcess[] }) {
  // AC1 names "which projects, how many prompts": a per-project prompts row carries only `project_id`, so its name comes
  // from the workspace's project list - the SHELL's query (review round 3), never a second fetcher on the same key.
  const { projects } = useShell();
  const nameOf = (id: string | undefined) => (id === undefined ? undefined : projects.data?.find((p) => p.id === id)?.name);
  // Review round 3: the slot figures above each row are the guard's; what the cut-over pauses is the server's exact count.
  const total = pausedPromptTotal(paused);
  const projectName = (p: { name: string; prompts?: number }) => (typeof p.prompts === "number" && p.prompts > 0 ? COPY.pausedProjectWithPrompts(p.name, p.prompts, fmtInt(p.prompts)) : p.name);
  return (
    <section aria-labelledby="plan-change-paused" className="rounded-md border border-line bg-surface-2 p-3">
      <p id="plan-change-paused" className="font-medium text-fg">
        {COPY.pausedHeading}
      </p>
      <ul className="mt-1 space-y-1">
        {paused.map((x, i) => (
          <li key={i}>
            {COPY.overRow(entitlementLabel(x.key), fmtInt(x.current), planName, fmtInt(x.limit), fmtInt(x.excess))}
            {x.items && x.items.length > 0 && <span className="block text-muted">{COPY.pausedProjects(x.items.map(projectName).join(", "))}</span>}
            {x.key !== "projects.max" && pausedLine(x, nameOf(x.project_id)) !== null && <span className="block text-muted">{pausedLine(x, nameOf(x.project_id))}</span>}
          </li>
        ))}
      </ul>
      {total !== null && <p className="mt-2 font-medium text-fg">{COPY.pausedPromptsTotal(total, fmtInt(total))}</p>}
      <p className="mt-2 text-muted">{COPY.pausedNote}</p>
    </section>
  );
}

/** A prompt row's line: the exact count it pauses when the server sent one, and on a per-project row, its project. */
function pausedLine(x: StructuralExcess, name: string | undefined): string | null {
  const perProject = typeof x.project_id === "string";
  if (typeof x.paused !== "number") return perProject ? (name !== undefined ? COPY.pausedPromptsIn(name) : COPY.pausedPromptsInOneProject) : null;
  if (x.paused === 0) return COPY.pausedPromptsNone;
  if (!perProject) return COPY.pausedPromptsCount(x.paused, fmtInt(x.paused));
  return COPY.pausedPromptsCountIn(name ?? COPY.oneProject, x.paused, fmtInt(x.paused));
}

function lostText(x: InformationalExcess): string {
  if (x.kind === "feature_lost") return COPY.lostFeature(entitlementLabel(x.key));
  if (x.kind === "addon_dropped") return COPY.lostAddon(fmtInt(x.quantity), ADDON_NOUN[x.addon]);
  const days = (d: number | null) => (d === null ? "unlimited" : d === 0 ? "none" : `${fmtInt(d)} days`);
  return COPY.retention(entitlementLabel(x.key), days(x.from_days), days(x.to_days));
}

function RefusalNote({ refusal, planName, cancellable }: { refusal: Refusal; planName: string; cancellable: boolean }) {
  if (refusal.kind === "exceeds") {
    return (
      <div role="alert" className="space-y-2">
        {refusal.excess.length > 0 ? <Over planName={planName} blocking={refusal.excess} /> : <p>{COPY.overUnknown}</p>}
        <p className="font-medium text-fg">{COPY.reduceFirst}</p>
      </div>
    );
  }
  return (
    <p role="alert" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-fg">
      {refusal.kind === "other" ? refusal.message : refusal.kind === "plan_change_pending" && !cancellable ? COPY.refusals.plan_change_unresolved : COPY.refusals[refusal.kind]}
    </p>
  );
}
