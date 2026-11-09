import { Portal } from "@/components/portal/Portal";

// `absolute`: no title template may append the platform name to an agency client's page (STORY-099: no platform branding where entitled).
export const metadata = { title: { absolute: "Shared report" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** /r/{token} — the shell and the password form only; no data is in this HTML (FR-POR-01). */
export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  return <Portal secret={(await params).token} />;
}
