import { forwardRef, type ButtonHTMLAttributes } from "react";
import { priceLabel } from "@/lib/credits/schedule";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";

type Props = { credits: number | null } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    children: string;
    variant?: "primary" | "secondary" | "ghost" | "danger";
    size?: "sm" | "md";
    /** Between the action and its price. The default is a middle dot; a screen that always wrote an em dash keeps it. */
    separator?: string;
    /** Text after the price on the same control (a page band, say). Not shown while the price is unknown. */
    suffix?: string;
    /** Leading glyph. Default: the credit mark when the action costs something. `false`: none. */
    icon?: IconName | false;
    /** What to say in place of the price while it is not known. Default "price unavailable". It is never "free". */
    unpriced?: string;
    /** While the action is in flight or the price is being fetched, this replaces the whole label (no price is claimed). */
    busy?: string;
  };

/**
 * Cost pattern 1 and 2 (ui-ux §8): the exact price is on the control itself, and a 0-credit action says "free" — a free control
 * with no price is indistinguishable from one whose price failed to load. `credits={null}` IS that failure: the control is
 * disabled and says the price is unavailable (or `unpriced`); it is never presented as free.
 * EVERY control that spends credits is this component (STORY-087 Cost AC1; tests/story-087-cost-button-adoption.test.ts).
 */
export const CostButton = forwardRef<HTMLButtonElement, Props>(function CostButton({ credits, children, separator = " · ", suffix, icon, unpriced = "price unavailable", busy, ...rest }, ref) {
  const glyph: IconName | false = icon === undefined ? (credits !== null && credits > 0 ? "credit" : false) : icon;
  const label = busy ?? `${children}${separator}${credits === null ? unpriced : priceLabel(credits) + (suffix ? ` · ${suffix}` : "")}`;
  return (
    <Button ref={ref} {...rest} disabled={rest.disabled || credits === null}>
      {glyph && <Icon name={glyph} size={glyph === "credit" ? 11 : 13} />}
      <span>{label}</span>
    </Button>
  );
});
