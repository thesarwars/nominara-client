import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BillingSettings } from "@/components/settings/BillingSettings";
import { IntegrationsSettings } from "@/components/settings/IntegrationsSettings";
import { PlanSettings } from "@/components/settings/PlanSettings";
import { SecuritySettings } from "@/components/settings/SecuritySettings";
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

export default async function SettingsPage({ params }: { params: Promise<{ section: string }> }) {
  const section = (await params).section;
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
