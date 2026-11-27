"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { AuditEvent } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { getAuditLog } from "@/lib/api/settings";
import { fmtDateTime } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { Section } from "./SettingsShell";
import { SupportAccess } from "./SupportAccess";

const ACTOR_WORD: Record<AuditEvent["actor_type"], string> = { user: "User", api_key: "API key", system: "System", support: "Support" };
const CATEGORIES = ["security", "billing", "workspace", "data"] as const;
const PAGE = 50;
const EXPORT_MAX_PAGES = 100;

/** The row names its actor by type and id, never by a name it does not carry; the system has no id. */
function Actor({ e }: { e: AuditEvent }) {
  if (e.actor_type === "system" || !e.actor_id) return <>{ACTOR_WORD[e.actor_type]}</>;
  return (
    <>
      {ACTOR_WORD[e.actor_type]} <span className="font-mono text-xs/inherit text-fg-2" title={e.actor_id}>{e.actor_id.slice(0, 8)}</span>
    </>
  );
}
const actorText = (e: AuditEvent) => (e.actor_id ? `${e.actor_type}:${e.actor_id}` : e.actor_type);
const resourceText = (e: AuditEvent) => (e.resource_id ? `${e.resource_type} ${e.resource_id.slice(0, 8)}` : e.resource_type);
const SEVERITY_TONE = { info: "info", notice: "info", warning: "warn", critical: "critical" } as const;

/** Trust & Access (FR-SET-04): live support grants, the audit log with filters and export, security events. */
export function TrustSettings() {
  const { ws, ents } = useShell();
  const tz = useWorkspaceTimezone();
  const [category, setCategory] = useState("");
  const log = useInfiniteQuery({
    queryKey: ["ws", ws ?? "", "audit", category],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const r = await getAuditLog({ category: (category || undefined) as AuditEvent["category"] | undefined, cursor: pageParam, limit: PAGE });
      return { rows: unwrap(r), next: r.ok ? (r.pagination?.cursor_next ?? null) : null };
    },
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: !!ws,
    placeholderData: (p) => p,
  });
  const security = useQuery({ queryKey: ["ws", ws ?? "", "audit", "security-events"], queryFn: async () => unwrap(await getAuditLog({ category: "security", limit: 8 })), enabled: !!ws });
  const rows = log.data?.pages.flatMap((p) => p.rows) ?? [];
  const canExport = ent(ents.data, "audit_log.export") === true;
  /** The export is the whole log for the filter, not just the pages on screen. */
  const exportCsv = async () => {
    const all: AuditEvent[] = [];
    let cursor: string | undefined;
    for (let n = 0; n < EXPORT_MAX_PAGES; n++) {
      const r = await getAuditLog({ category: (category || undefined) as AuditEvent["category"] | undefined, cursor, limit: 200 });
      if (!r.ok) return;
      all.push(...r.data);
      if (!r.pagination?.has_more || !r.pagination.cursor_next) break;
      cursor = r.pagination.cursor_next;
    }
    const csv = [["occurred_at", "actor", "action", "resource", "category", "severity", "request_id"], ...all.map((e) => [e.occurred_at, actorText(e), e.action, resourceText(e), e.category, e.severity, e.request_id])];
    const a = document.createElement("a");
    a.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"))}`;
    a.download = "audit-log.csv";
    a.click();
  };
  return (
    <>
      <SupportAccess ws={ws} tz={tz} />
      <Section
        flush
        title="Audit log"
        actions={
          <>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" size="sm">
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c === "data" ? "Data and sharing" : c[0]!.toUpperCase() + c.slice(1)}
                </option>
              ))}
            </Select>
            {canExport ? (
              <Button size="sm" onClick={() => void exportCsv()}>
                <Icon name="download" size={13} /> Export CSV
              </Button>
            ) : (
              <EntitlementGate plan={minPlanFor("audit_log.export", (v) => v === true)}>
                <Icon name="download" size={13} /> Export
              </EntitlementGate>
            )}
          </>
        }
      >
        {log.isPending && !log.data ? (
          <Skeleton className="m-5 h-40 w-auto" />
        ) : log.isError && !log.data ? (
          <ErrorState message="The audit log could not be loaded." onRetry={() => void log.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="No audit events yet" body="Security, billing, workspace and sharing actions appear here as they happen." />
        ) : (
          <>
            <div className="overflow-x-auto">
            <table className="w-full min-w-176 text-ui">
              <thead className="bg-canvas text-left font-mono text-2xs tracking-widest text-muted uppercase">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">When</th>
                  <th scope="col" className="px-2 py-2.5 font-medium">Who</th>
                  <th scope="col" className="px-2 py-2.5 font-medium">What</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Resource</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="tnum px-5 py-2.5 font-mono text-xs/inherit text-fg-2">{fmtDateTime(e.occurred_at, tz)}</td>
                    <td className="px-2 py-2.5 text-fg">
                      <Actor e={e} />
                    </td>
                    <td className="px-2 py-2.5">
                      <code className="font-mono text-xs/inherit text-fg">{e.action}</code> {e.severity !== "info" && <Badge tone={SEVERITY_TONE[e.severity]}>{e.severity}</Badge>}
                    </td>
                    <td className="px-5 py-2.5 text-fg-2">{resourceText(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {log.hasNextPage && (
              <div className="border-t border-line px-5 py-3">
                <Button size="sm" onClick={() => void log.fetchNextPage()} disabled={log.isFetchingNextPage}>
                  {log.isFetchingNextPage ? "Loading…" : "Load more"}
                </Button>
              </div>
            )}
          </>
        )}
      </Section>
      <Section title="Security events" subtitle="Sign-ins, role changes, keys and integrations">
        <ul className="text-ui">
          {(security.data ?? []).slice(0, 8).map((e) => (
            <li key={e.id} className="flex gap-3 border-b border-line py-2 last:border-b-0">
              <span className="tnum w-36 shrink-0 font-mono text-xs/inherit text-fg-2">{fmtDateTime(e.occurred_at, tz)}</span>
              <span className="text-fg">
                <Actor e={e} /> · {e.action.replace(/[._]/g, " ")}
                {e.resource_id ? ` — ${resourceText(e)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
