import { TIERS } from "./snapshot";

/**
 * The plan-only hint (decision 78(b)): the marketing site's /pricing reads this to mark "your plan", with no API request.
 * It carries the plan key and nothing else: no workspace, no user, no identifier. Script-readable by design, since the
 * static pricing page has no server to read it.
 */
export const PLAN_HINT_COOKIE = "nominara_plan";
const THIRTY_DAYS = 60 * 60 * 24 * 30;

/**
 * The `document.cookie` string, or null when `planKey` is not one of the five plans (nothing else is ever written).
 * `domain` is the parent domain shared with the marketing site; unset (local development) the cookie is host-only.
 */
export function planHintCookie(planKey: string, domain?: string, maxAge = THIRTY_DAYS): string | null {
  if (!(TIERS as readonly string[]).includes(planKey)) return null;
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  return `${PLAN_HINT_COOKIE}=${planKey}; Path=/; Max-Age=${maxAge}; SameSite=Lax${domain ? `; Domain=${domain}` : ""}${secure}`;
}

/** The `document.cookie` string that expires the hint: same name, Path and Domain it was set with, or the browser keeps the original (decision 85(a)). */
export function clearPlanHintCookie(domain?: string): string {
  return `${PLAN_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${domain ? `; Domain=${domain}` : ""}`;
}
