import Link from "next/link";
import { useId, type ReactNode } from "react";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/**
 * An entitlement gate is a DISABLED control with the reason and the plan that unlocks it — never a
 * hidden control and never an error after the click (NFR-UI-10, ui-ux §8 pattern 3).
 */
export function EntitlementGate({ children, plan, size = "sm" }: { children: ReactNode; plan: Tier | null; size?: "sm" | "md" }) {
  const reasonId = useId();
  return (
    <span className="inline-flex flex-col gap-0.5">
      <Button size={size} disabled aria-describedby={reasonId}>
        {children}
      </Button>
      <span id={reasonId} className="text-2xs text-muted">
        {plan ? `Requires the ${PLAN_NAME[plan]} plan` : "Not available on your plan"} ·{" "}
        <Link href="/settings/plan" className="inline-flex items-center gap-0.5 text-primary-ink hover:underline">
          see plan comparison <Icon name="arrowRight" size={12} />
        </Link>
      </span>
    </span>
  );
}
