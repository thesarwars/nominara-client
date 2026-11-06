import type { Metadata } from "next";
import type { ReactNode } from "react";
import { geist } from "@/lib/design/font";
import { PortalProviders } from "@/components/portal/PortalProviders";
import "./globals.css";

/** Root layout of the PORTAL build target only (svc-portal). Never indexed (FR-AGY-01q). */
export const metadata: Metadata = {
  title: { default: "Shared report", template: "%s" },
  robots: { index: false, follow: false },
  // An empty icon, so the browser never asks the platform for a favicon on an agency's client-facing page (STORY-099: no platform asset request).
  icons: { icon: "data:," },
};

export default function PortalRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <body>
        <PortalProviders>{children}</PortalProviders>
      </body>
    </html>
  );
}
