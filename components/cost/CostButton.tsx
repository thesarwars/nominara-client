import type { ButtonHTMLAttributes } from "react";
import { priceLabel } from "@/lib/credits/schedule";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/**
 * Cost pattern 1 and 2 (ui-ux §8): the exact price is on the control itself, and a 0-credit action says "free" — a free control
 * with no price is indistinguishable from one whose price failed to load. `credits={null}` IS that failure: the control is
 * disabled and says the price is unavailable; it is never presented as free.
 */
export function CostButton({ credits, children, ...rest }: { credits: number | null } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { children: string; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" }) {
  const price = credits === null ? "price unavailable" : priceLabel(credits);
  return (
    <Button {...rest} disabled={rest.disabled || credits === null}>
      {credits !== null && credits > 0 && <Icon name="credit" size={11} />}
      <span>
        {children} · {price}
      </span>
    </Button>
  );
}
