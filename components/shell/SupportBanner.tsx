"use client";

import Link from "next/link";
import { GRANT_SCOPE_LABEL, grantAccessLabel } from "@/lib/copy/support-access";
import { fmtDateTime, fmtUtc } from "@/lib/format";
import { useActiveGrants } from "@/lib/session";
import { Icon } from "@/components/ui/Icon";

/**
 * The persistent support-access banner (security-and-tenancy §11, STORY-096 scenario 8). Shown only
 * while a grant is active; scope and read-only/write are stated in words, not colour alone.
 */
export function SupportBanner({ ws, tz = "UTC" }: { ws: string | null; tz?: string }) {
  const grants = useActiveGrants(ws);
  const active = grants.data ?? [];
  if (active.length === 0) return null;
  const g = active[0]!;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 bg-warn-bg px-4 py-1.5 text-xs/inherit text-warn">
      <Icon name="shield" size={13} />
      <span>
        Support access is active — {GRANT_SCOPE_LABEL[g.scope]}, {grantAccessLabel(g)} — until{" "}
        <time dateTime={g.expires_at} title={fmtUtc(g.expires_at)}>
          {fmtDateTime(g.expires_at, tz)}
        </time>
        {active.length > 1 ? ` (and ${active.length - 1} more)` : ""}.
      </span>
      <Link href="/settings/trust" className="font-semibold underline">
        Review
      </Link>
    </div>
  );
}
