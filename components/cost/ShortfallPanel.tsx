"use client";

import Link from "next/link";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { fmtCredits, fmtInt } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

export interface Shortfall {
  required: number;
  available: number;
  packs: { key: string; credits: number; price_usd: string }[];
}

/** The purchase-in-place step of a 402: the gap, the packs that close it, and the reminder that scheduled tracking continues. */
export function ShortfallPanel({ shortfall, onClose }: { shortfall: Shortfall; onClose: () => void }) {
  return (
    <div className="space-y-3 text-ui">
      <p className="font-medium text-fg">Short by {fmtCredits(shortfall.required - shortfall.available)}</p>
      <p className="text-muted">
        This needs {fmtCredits(shortfall.required)}; your wallet has {fmtInt(shortfall.available)} available. {METRIC_COPY.scheduled_tracking_continues}
      </p>
      <ul className="divide-y divide-line rounded-md border border-line">
        {shortfall.packs.map((p) => (
          <li key={p.key} className="flex items-center justify-between px-3 py-2">
            <span>
              {fmtCredits(p.credits)} <span className="text-muted">· ${p.price_usd}</span>
            </span>
            <Link href={`/settings/billing?pack=${p.key}`} className="inline-flex items-center gap-1 text-xs/inherit font-semibold text-primary-ink hover:underline">
              Buy <Icon name="arrowRight" size={12} />
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <Button onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}
