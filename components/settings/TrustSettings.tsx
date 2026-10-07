"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { getAuditLog } from "@/lib/api/settings";
import { getAccessGrants } from "@/lib/api/session";
import { fmtDateTime } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { ent } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { Section } from "./SettingsShell";

/** Trust & Access (FR-SET-04): live support grants, the audit log with filters and export, security events. */
export function TrustSettings() {
  const { ws, ents, me } = useShell();
  const tz = me.data?.timezone ?? "UTC";
  const [category, setCategory] = useState("");
  const grants = useQuery({ queryKey: ["ws", ws ?? "", "grants"], queryFn: async () => unwrap(await getAccessGrants()), enabled: !!ws });
  const log = useQuery({ queryKey: ["ws", ws ?? "", "audit", category], queryFn: async () => unwrap(await getAuditLog({ category: category || undefined })), enabled: !!ws, placeholderData: (p) => p });
  const security = useQuery({ queryKey: ["ws", ws ?? "", "audit", "security"], queryFn: async () => unwrap(await getAuditLog({ category: "security" })), enabled: !!ws });
  const canExport = ent(ents.data, "audit_log.export") === true;
  const exportCsv = () => {
    const rows = [["at", "actor", "action", "target", "category", "severity", "ip"], ...(log.data ?? []).map((e) => [e.at, e.actor, e.action, e.target ?? "", e.category, e.severity, e.ip ?? ""])];
    const a = document.createElement("a");
    a.href = `data:text/csv;charset=utf-8,${encodeURIComponent(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"))}`;
    a.download = "audit-log.csv";
    a.click();
  };
  return (
    <>
      <Section title="Support access" subtitle="Nominara staff can see your data only through a time-boxed grant, shown here and in the top bar">
        {(grants.data ?? []).length === 0 ? (
          <p className="flex items-center gap-2 text-[13px] text-ok">
            <Icon name="check" size={14} /> No one from Nominara has access right now.
          </p>
        ) : (
          <ul className="space-y-1 text-[13px]">
            {grants.data!.map((g) => (
              <li key={g.grant_id} className="text-fg">
                {g.scope} · until {fmtDateTime(g.expires_at, tz)}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section
        title="Audit log"
        actions={
          <>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" size="xs">
              <option value="">All categories</option>
              <option value="security">Security</option>
              <option value="billing">Billing</option>
              <option value="workspace">Workspace</option>
              <option value="data">Data and sharing</option>
            </Select>
            {canExport ? (
              <Button size="sm" onClick={exportCsv}>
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
        <table className="w-full text-[13px]">
          <thead className="border-b border-line text-left text-[11px] text-muted">
            <tr>
              <th className="py-1.5 font-medium">When</th>
              <th className="py-1.5 font-medium">Who</th>
              <th className="py-1.5 font-medium">What</th>
              <th className="py-1.5 font-medium">Target</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(log.data ?? []).map((e) => (
              <tr key={e.id}>
                <td className="tnum py-1.5 text-fg-2">{fmtDateTime(e.at, tz)}</td>
                <td className="py-1.5 text-fg">{e.actor}</td>
                <td className="py-1.5">
                  <code className="font-mono text-[12px] text-fg">{e.action}</code> {e.severity !== "info" && <Badge tone={e.severity === "warning" ? "warn" : "info"}>{e.severity}</Badge>}
                </td>
                <td className="py-1.5 text-fg-2">{e.target ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Security events" subtitle="Sign-ins, role changes, keys and integrations">
        <ul className="space-y-1 text-[13px]">
          {(security.data ?? []).slice(0, 8).map((e) => (
            <li key={e.id} className="flex gap-2">
              <span className="tnum w-32 shrink-0 text-fg-2">{fmtDateTime(e.at, tz)}</span>
              <span className="text-fg">
                {e.actor} · {e.action.replace(/[._]/g, " ")}
                {e.target ? ` — ${e.target}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
