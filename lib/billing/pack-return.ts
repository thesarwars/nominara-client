/**
 * The return trip from Stripe's hosted Checkout for a credit pack (STORY-076a).
 *
 * Credits land in the ledger ONLY on the verified webhook, so the interface must not say they have
 * arrived until the wallet shows them. The purchase is remembered in sessionStorage (with the
 * balance at click time) so the return page can tell "paid, not yet settled" from "settled".
 */
export const PACK_STORE_KEY = "nominara.pack-purchase";
/** After this long without the wallet rising, stop promising and point at the ledger instead. */
export const PACK_SLOW_AFTER_MS = 3 * 60_000;

export interface PendingPack {
  ws: string;
  purchase_id: string;
  pack_key: string;
  credits: number;
  /** `available` when the operator clicked Buy. */
  baseline: number;
  at: number;
}

export type Settlement = "confirming" | "landed" | "slow";

/** "landed" is claimed only from an observed wallet balance, never from the redirect itself. */
export function settlement(p: PendingPack, available: number | undefined, elapsedMs: number): Settlement {
  if (available !== undefined && available >= p.baseline + p.credits) return "landed";
  return elapsedMs >= PACK_SLOW_AFTER_MS ? "slow" : "confirming";
}

export function rememberPackPurchase(storage: Pick<Storage, "setItem">, p: PendingPack): void {
  storage.setItem(PACK_STORE_KEY, JSON.stringify(p));
}

/** A remembered purchase older than this is not "the one just made": a stale entry must never read as landed. */
export const PACK_REMEMBER_MS = 30 * 60_000;

export function readPackPurchase(storage: Pick<Storage, "getItem">, ws: string, now: number): PendingPack | null {
  const p = parsePackPurchase(storage.getItem(PACK_STORE_KEY), ws);
  return p && now - p.at < PACK_REMEMBER_MS ? p : null;
}

export function parsePackPurchase(raw: string | null, ws: string): PendingPack | null {
  try {
    const p = JSON.parse(raw ?? "null") as PendingPack | null;
    return p && p.ws === ws && typeof p.credits === "number" && typeof p.baseline === "number" ? p : null;
  } catch {
    return null;
  }
}

export function clearPackPurchase(storage: Pick<Storage, "removeItem">): void {
  storage.removeItem(PACK_STORE_KEY);
}

export type PackReturn = "success" | "cancel";
export function parsePackReturn(v: string | null | undefined): PackReturn | null {
  return v === "success" || v === "cancel" ? v : null;
}

/**
 * The API builds Checkout's return URL as /settings/plan?credit_pack=success|cancel. The wallet and
 * the packs live on Billing, so that return is forwarded there. Only the two known values pass.
 */
export function packReturnRedirect(section: string, search: Record<string, string | string[] | undefined>): string | null {
  if (section !== "plan") return null;
  const v = parsePackReturn(Array.isArray(search.credit_pack) ? search.credit_pack[0] : search.credit_pack);
  return v ? `/settings/billing?credit_pack=${v}` : null;
}

export { PACK_RETURN_COPY } from "@/lib/copy/metrics";

/**
 * A credit pack is paid on Stripe's hosted page and credits land only when the verified webhook
 * settles it (STORY-076a). The purchase response is therefore never a grant: the app redirects.
 */
export type CheckoutTarget = { kind: "hosted"; url: string } | { kind: "demo"; path: string } | { kind: "refused" };

/** Only an https URL leaves the app. A same-origin path is the demo backend's stand-in; anything else is refused. */
export function checkoutTarget(url: string): CheckoutTarget {
  if (/^https:\/\/[^/\s]/i.test(url)) return { kind: "hosted", url };
  if (url.startsWith("/") && !url.startsWith("//")) return { kind: "demo", path: url };
  return { kind: "refused" };
}

/** `?credit_pack=` is set by the API on the success and cancel URLs it gives Stripe. */
export function packReturn(search: URLSearchParams): PackReturn | null {
  return parsePackReturn(search.get("credit_pack"));
}
