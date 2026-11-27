"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { GSC_COPY } from "@/lib/copy/metrics";
import { minPlanFor } from "@/lib/plans/snapshot";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useShell } from "@/components/shell/useShell";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";
import { GscProjectRow } from "./GscProjectRow";
import { Section } from "./SettingsShell";

/** Integrations (FR-SET-06): credentials are never shown; missing tiers render as disabled cards naming the plan. */
export function IntegrationsSettings() {
  const { ws, ents, projects, me } = useShell();
  const tz = useWorkspaceTimezone();
  const outcome = useSearchParams()?.get("gsc");
  const said = outcome === "connected" || outcome === "refused" || outcome === "unavailable" ? outcome : null;
  const allowed = ent(ents.data, "integrations.gsc") === true;
  const linkBtn = "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3 text-ui font-medium whitespace-nowrap text-fg transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
  return (
    <>
      <Section title="Google Search Console" subtitle="Read-only, connected per project. Classic Search Console data feeds attribution and prompt discovery. Free.">
        {said && (
          <p role="status" className="mb-3 flex items-start gap-2 rounded-md bg-surface-2 px-3 py-2 text-ui text-fg-2">
            <Icon name={said === "connected" ? "check" : "info"} size={14} className="mt-0.5" /> {GSC_COPY.outcome[said]}
          </p>
        )}
        {!allowed ? (
          <EntitlementGate plan={minPlanFor("integrations.gsc", (v) => v === true)}>
            <Icon name="link" size={13} /> Connect Search Console
          </EntitlementGate>
        ) : projects.isLoading ? (
          <Skeleton className="h-15.5" />
        ) : (projects.data ?? []).length === 0 ? (
          <p className="text-ui text-muted">No projects yet. Search Console is connected to a project once one exists.</p>
        ) : (
          <ul className="space-y-4">
            {(projects.data ?? []).map((p) => (
              <GscProjectRow key={p.id} project={p} ws={ws ?? ""} tz={tz} email={me.data?.user?.email} />
            ))}
          </ul>
        )}
      </Section>
      <Section title="AI referral tracking" subtitle="A one-line snippet per project, set up from its Attribution page">
        {projects.isLoading ? (
          <Skeleton className="h-13.5" />
        ) : (projects.data ?? []).length === 0 ? (
          <p className="text-ui text-muted">No projects yet. Create a project, then set up its snippet from the Attribution page.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line text-ui">
            {(projects.data ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5.5">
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
