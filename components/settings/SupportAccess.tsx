"use client";

import { GRANT_SCOPE_LABEL, grantAccessLabel } from "@/lib/copy/support-access";
import { fmtDateTime, fmtUtc } from "@/lib/format";
import { useActiveGrants } from "@/lib/session";
import { Icon } from "@/components/ui/Icon";
import { Badge } from "@/components/ui/Badge";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Section } from "./SettingsShell";

/**
 * Support access (FR-SET-04, NEW-D-5): who from Nominara can see this workspace right now. Read-only by
 * design — grants are created and revoked by Nominara staff through an ops tool and end on their own.
 */
export function SupportAccess({ ws, tz }: { ws: string | null; tz: string }) {
  const grants = useActiveGrants(ws);
  return (
    <Section title="Support access" subtitle="Nominara staff can see your data only through a time-boxed grant, shown here and in the top bar">
      {grants.isPending ? (
        <div className="space-y-2" aria-busy>
          <Skeleton className="h-10 w-full" />
        </div>
      ) : grants.isError ? (
        <ErrorState message={grants.error.message} onRetry={() => void grants.refetch()} />
      ) : grants.data.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg bg-ok-bg px-3.5 py-2.5 text-ui text-ok">
          <Icon name="check" size={14} /> No one from Nominara has access right now.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-line rounded-lg border border-line text-ui">
            {grants.data.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <Badge tone={g.allow_write ? "warn" : "neutral"}>
                  {GRANT_SCOPE_LABEL[g.scope]} · {grantAccessLabel(g)}
                </Badge>
                <span className="font-mono text-xs/inherit text-fg">{g.ticket_ref}</span>
                <span className="min-w-0 flex-1 text-fg-2">{g.justification}</span>
                <span className="text-xs/inherit text-muted">
                  until{" "}
                  <time dateTime={g.expires_at} title={fmtUtc(g.expires_at)}>
                    {fmtDateTime(g.expires_at, tz)}
                  </time>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs/inherit text-muted">Each grant is time-boxed (four hours at most) and expires on its own. Every use is written to the audit log below.</p>
        </>
      )}
    </Section>
  );
}
