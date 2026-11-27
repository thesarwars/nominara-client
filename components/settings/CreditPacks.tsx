"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { unwrap } from "@/lib/api/errors";
import { getWallet } from "@/lib/api/session";
import { listCreditPacks, purchasePack } from "@/lib/api/settings";
import { clearPackPurchase, PACK_STORE_KEY, parsePackReturn, parsePackPurchase, readPackPurchase, rememberPackPurchase, settlement } from "@/lib/billing/pack-return";
import { fmtCredits, fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { Button } from "@/components/ui/Button";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { useCan } from "@/lib/permissions/useCan";
import { cx } from "@/components/ui/cx";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { Section } from "./SettingsShell";

const DEFAULT_POLL_MS = 3000;

/**
 * Buy credits (STORY-076a, FR-CRD-07). A purchase leaves the app for Stripe's hosted Checkout; credits
 * land only when the webhook is verified. This component therefore never says "added" from a click:
 * on return it polls the wallet (bounded, and ONLY while a return is in progress) and reports the
 * credits once the balance shows them.
 */
export function CreditPacks({ ws, rolloverMonths = null, navigate = (url) => window.location.assign(url), pollMs = DEFAULT_POLL_MS }: { ws: string | null; /** `credits.rollover_purchased_months` from the entitlements endpoint; unknown renders without a figure, never a typed one. */ rolloverMonths?: number | null; navigate?: (url: string) => void; pollMs?: number }) {
  const push = useToasts((s) => s.push);
  const search = useSearchParams();
  const returned = parsePackReturn(search.get("credit_pack"));
  const packs = useQuery({ queryKey: ["billing", "packs"], queryFn: async () => unwrap(await listCreditPacks()) });
  // sessionStorage is an external store: read it without a server snapshot so hydration stays clean.
  const stored = useSyncExternalStore(
    () => () => undefined,
    () => (ws && readPackPurchase(sessionStorage, ws, Date.now()) ? sessionStorage.getItem(PACK_STORE_KEY) : null),
    () => null,
  );
  const pending = useMemo(() => (returned === "success" && ws ? parsePackPurchase(stored, ws) : null), [returned, ws, stored]);
  const waiting = !!ws && pending !== null;
  useEffect(() => {
    if (returned === "cancel") clearPackPurchase(sessionStorage);
  }, [returned]);

  // The wallet is read from the cache the shell keeps current from response headers and realtime events.
  // This query fetches ONLY while a Checkout return is waiting for its credits, then stops: an idle
  // session never polls the wallet (NFR-UI-09).
  const wallet = useQuery({
    queryKey: qk.wallet(ws ?? ""),
    queryFn: async () => unwrap(await getWallet()),
    enabled: waiting,
    refetchInterval: (q) => (pending && settlement(pending, q.state.data?.available, Date.now() - pending.at) === "confirming" ? pollMs : false),
  });
  const state = pending ? settlement(pending, wallet.data?.available, wallet.dataUpdatedAt ? wallet.dataUpdatedAt - pending.at : 0) : null;

  // POST /v1/credit-packs/{key}/purchase requires billing:write.
  const canBuy = useCan("billing:write");
  const buy = useMutation({
    mutationFn: async (key: string) => unwrap(await purchasePack(key)),
    onSuccess: (r, key) => {
      const pack = packs.data?.find((p) => p.key === key);
      if (ws && pack) rememberPackPurchase(sessionStorage, { ws, purchase_id: r.purchase_id, pack_key: key, credits: pack.credits, baseline: wallet.data?.available ?? 0, at: Date.now() });
      navigate(r.checkout_url);
    },
    onError: (e: Error) => push({ title: "Couldn't start the purchase", body: e.message, tone: "critical" }),
  });
  const highlight = search.get("pack");

  return (
    <Section title="Buy credits" subtitle={`One-time packs; purchased credits ${rolloverMonths === null ? "roll over" : `last ${rolloverMonths} months`}. You pay on Stripe's secure page.`}>
      {returned === "cancel" && (
        <p role="status" className="mb-3 rounded-lg bg-canvas px-3.5 py-2.5 text-ui text-fg-2">
          Checkout was cancelled — no charge was made.
        </p>
      )}
      {returned === "success" && pending && (
        <p role="status" className="mb-3 rounded-lg bg-canvas px-3.5 py-2.5 text-ui text-fg-2">
          {state === "landed"
            ? `${fmtCredits(pending.credits)} added — the payment is confirmed and the wallet shows them.`
            : state === "slow"
              ? "Still waiting on Stripe's confirmation. If you were charged, the credits will appear here and in the ledger as soon as it arrives; nothing else is needed."
              : "Payment received. Credits arrive when Stripe confirms it — usually within a minute. This page checks your balance and will say when they are in."}
        </p>
      )}
      {packs.isPending ? (
        <div className="flex gap-3" aria-busy>
          <Skeleton className="h-12 w-72" />
          <Skeleton className="h-12 w-72" />
        </div>
      ) : packs.isError ? (
        <ErrorState message={packs.error.message} onRetry={() => void packs.refetch()} />
      ) : packs.data.length === 0 ? (
        <EmptyState title="No credit packs are available on your plan" body="Your plan includes its own monthly credits, and scheduled tracking costs 0 credits. Upgrade to unlock one-time packs." />
      ) : (
        <>
        <ul className="flex flex-wrap gap-3">
          {packs.data.map((p) => (
            <li key={p.key} className={cx("flex items-center gap-3 rounded-lg border bg-surface px-4 py-3 text-ui", highlight === p.key ? "border-primary ring-2 ring-primary-soft" : "border-line")}>
              <span className="font-medium text-fg">{p.display_name}</span>
              <span className="tnum font-mono font-semibold text-fg">{fmtCredits(p.credits)}</span>
              <span className="tnum font-mono text-fg-2">${p.price_usd}</span>
              <Button size="sm" variant={highlight === p.key ? "primary" : "secondary"} onClick={() => buy.mutate(p.key)} disabled={!canBuy.allowed || buy.isPending} aria-describedby={reasonId(canBuy, "buy-perm-reason")} aria-label={`Buy ${p.display_name}, ${fmtInt(p.credits)} credits for $${p.price_usd}`}>
                Buy
              </Button>
            </li>
          ))}
        </ul>
        <PermissionReason id="buy-perm-reason" can={canBuy} className="mt-2 block !text-xs/inherit" />
        </>
      )}
    </Section>
  );
}
