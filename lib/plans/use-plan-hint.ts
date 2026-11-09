"use client";

import { useEffect } from "react";
import { planHintCookie } from "./hint";

/** Keeps the plan-only hint in step with the entitlements the shell has loaded. Writes nothing until the plan is known. */
export function usePlanHint(planKey: string | undefined): void {
  useEffect(() => {
    if (!planKey) return;
    const cookie = planHintCookie(planKey, process.env.NEXT_PUBLIC_PLAN_HINT_DOMAIN);
    if (cookie) document.cookie = cookie;
  }, [planKey]);
}
