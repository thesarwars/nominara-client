import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { BillingSettings } from "@/components/settings/BillingSettings";
import { IntegrationsSettings } from "@/components/settings/IntegrationsSettings";
import { PersonaSettings } from "@/components/settings/PersonaSettings";
import { PlanSettings } from "@/components/settings/PlanSettings";
import { SecuritySettings } from "@/components/settings/SecuritySettings";
import { packReturnRedirect } from "@/lib/billing/pack-return";
import { SETTINGS } from "@/components/settings/nav";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { TeamSettings } from "@/components/settings/TeamSettings";
import { TrustSettings } from "@/components/settings/TrustSettings";
import { WhitelabelSettings } from "@/components/settings/WhitelabelSettings";
import { WorkspaceSettings } from "@/components/settings/WorkspaceSettings";

const PANELS = {
  workspace: WorkspaceSettings,
  team: TeamSettings,
  security: SecuritySettings,
  preferences: PersonaSettings,
  trust: TrustSettings,
  billing: BillingSettings,
  plan: PlanSettings,
  integrations: IntegrationsSettings,
  whitelabel: WhitelabelSettings,
} as const;

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  return { title: SETTINGS.find((s) => s.key === section)?.label ?? "Settings" };
}

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const section = (await params).section;
  // Stripe's Checkout return URL for a credit pack is /settings/plan?credit_pack=...; the wallet lives on Billing.
  const forward = packReturnRedirect(section, await searchParams);
  if (forward) redirect(forward);
  const Panel = PANELS[section as keyof typeof PANELS];
  if (!Panel) notFound();
  return (
    <SettingsShell section={section}>
      <Suspense>
        <Panel />
      </Suspense>
    </SettingsShell>
  );
}
