"use client";

import { DemoDataBadge } from "@/components/ui/DemoDataBadge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { unwrap } from "@/lib/api/errors";
import { connectGsc, disconnectGsc, getGsc } from "@/lib/api/settings";
import { fmtDate } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { ent } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Section } from "./SettingsShell";

/** Integrations (FR-SET-06): credentials are never shown; missing tiers render as disabled cards naming the plan. */
export function IntegrationsSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, me, projects } = useShell();
  const tz = me.data?.timezone ?? "UTC";
  const allowed = ent(ents.data, "integrations.gsc") === true;
  const gsc = useQuery({ queryKey: ["ws", ws ?? "", "gsc"], queryFn: async () => unwrap(await getGsc()), enabled: !!ws && allowed });
  const set = (d: unknown) => qc.setQueryData(["ws", ws ?? "", "gsc"], d);
  const connect = useMutation({ mutationFn: async () => unwrap(await connectGsc()), onSuccess: set, onError: (e: Error) => push({ title: "Couldn't connect", body: e.message, tone: "critical" }) });
  const disconnect = useMutation({ mutationFn: async () => unwrap(await disconnectGsc()), onSuccess: () => qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "gsc"] }) });
  const g = gsc.data;
  return (
    <>
      <Section title="Google Search Console" subtitle="Read-only. AI-surface impressions feed attribution; real queries feed prompt discovery. Free.">
        <DemoDataBadge data={gsc.data} listed={["GET", "/v1/integrations/gsc"]} />
        {!allowed ? (
          <EntitlementGate plan={minPlanFor("integrations.gsc", (v) => v === true)}>
            <Icon name="link" size={13} /> Connect Search Console
          </EntitlementGate>
        ) : g?.connected ? (
          <div className="space-y-2 text-[13px]">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-fg">{g.property}</span>
              <Badge tone={g.health === "healthy" ? "ok" : g.health === "unauthorized" ? "critical" : "info"}>{g.health}</Badge>
            </p>
            <p className="text-fg-2">
              {g.last_sync_date ? `Data through ${fmtDate(g.last_sync_date, tz)} — Google's data lags 2–3 days.` : "First sync in progress — up to 16 months are backfilled."}
            </p>
            <Button size="sm" variant="ghost" onClick={() => disconnect.mutate()}>
              Disconnect — synced history is kept
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="primary" onClick={() => connect.mutate()} disabled={connect.isPending}>
            <Icon name="link" size={13} /> Connect with Google — read-only access
          </Button>
        )}
      </Section>
      <Section title="AI referral tracking" subtitle="A one-line snippet per project, set up from its Attribution page">
        <ul className="space-y-1 text-[13px]">
          {(projects.data ?? []).map((p) => (
            <li key={p.id}>
              <Link href={`/p/${p.slug}/attribution`} className="inline-flex items-center gap-1 text-primary-ink hover:underline">
                {p.name} <Icon name="arrowRight" size={12} />
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
