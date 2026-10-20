"use client";

import { DemoDataBadge } from "@/components/ui/DemoDataBadge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { connectGsc, disconnectGsc, getGsc } from "@/lib/api/settings";
import { fmtDate } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Section } from "./SettingsShell";

/** Integrations (FR-SET-06): credentials are never shown; missing tiers render as disabled cards naming the plan. */
export function IntegrationsSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, projects } = useShell();
  const tz = useWorkspaceTimezone();
  const allowed = ent(ents.data, "integrations.gsc") === true;
  const gsc = useQuery({ queryKey: ["ws", ws ?? "", "gsc"], queryFn: async () => unwrap(await getGsc()), enabled: !!ws && allowed });
  const set = (d: unknown) => qc.setQueryData(["ws", ws ?? "", "gsc"], d);
  const connect = useMutation({ mutationFn: async () => unwrap(await connectGsc()), onSuccess: set, onError: (e: Error) => push({ title: "Couldn't connect", body: e.message, tone: "critical" }) });
  const disconnect = useMutation({ mutationFn: async () => unwrap(await disconnectGsc()), onSuccess: () => qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "gsc"] }) });
  const g = gsc.data;
  const [confirmOff, setConfirmOff] = useState(false);
  const row = "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-md border border-line px-3 py-3 text-[13px]";
  const linkBtn = "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3 text-[13px] font-medium whitespace-nowrap text-fg transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
  return (
    <>
      <Section title="Google Search Console" subtitle="Read-only. AI-surface impressions feed attribution; real queries feed prompt discovery. Free.">
        {!allowed ? (
          <EntitlementGate plan={minPlanFor("integrations.gsc", (v) => v === true)}>
            <Icon name="link" size={13} /> Connect Search Console
          </EntitlementGate>
        ) : gsc.isLoading ? (
          <Skeleton className="h-[62px]" />
        ) : gsc.isError ? (
          <ErrorState message="Search Console status didn’t load." onRetry={() => void gsc.refetch()} />
        ) : g?.connected ? (
          <div className={row}>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium break-all text-fg">{g.property}</span>
                <Badge tone={g.health === "healthy" ? "ok" : g.health === "unauthorized" ? "critical" : "info"}>{g.health}</Badge>
                <DemoDataBadge data={gsc.data} listed={["GET", "/v1/integrations/gsc"]} />
              </div>
              <p className="text-[12px] text-muted">
                {g.last_sync_date ? `Data through ${fmtDate(g.last_sync_date, tz)} · Google's data lags 2–3 days` : "First sync in progress · up to 16 months are backfilled"}
              </p>
            </div>
            <Button size="sm" variant="secondary" className="text-critical!" onClick={() => setConfirmOff(true)} disabled={disconnect.isPending}>
              Disconnect
            </Button>
          </div>
        ) : (
          <div className={row}>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-fg">Not connected</span>
                <DemoDataBadge data={gsc.data} listed={["GET", "/v1/integrations/gsc"]} />
              </div>
              <p className="text-[12px] text-muted">Read-only access through Google sign-in.</p>
            </div>
            <Button size="sm" variant="primary" onClick={() => connect.mutate()} disabled={connect.isPending}>
              <Icon name="link" size={13} /> Connect
            </Button>
          </div>
        )}
        <Modal open={confirmOff} onOpenChange={setConfirmOff} title="Disconnect Search Console?" description="Synced history is kept.">
          <div className="flex justify-end gap-2 text-[13px]">
            <Button onClick={() => setConfirmOff(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmOff(false);
                disconnect.mutate();
              }}
            >
              Disconnect
            </Button>
          </div>
        </Modal>
      </Section>
      <Section title="AI referral tracking" subtitle="A one-line snippet per project, set up from its Attribution page">
        {projects.isLoading ? (
          <Skeleton className="h-[54px]" />
        ) : (projects.data ?? []).length === 0 ? (
          <p className="text-[13px] text-muted">No projects yet. Create a project, then set up its snippet from the Attribution page.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
            {(projects.data ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5">
                <span className="min-w-0 font-medium text-fg">{p.name}</span>
                <Link href={`/p/${p.slug}/attribution`} aria-label={`Set up referral tracking for ${p.name}`} className={linkBtn}>
                  Set up <Icon name="arrowRight" size={12} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
