import type { Metadata } from "next";
import type { ReactNode } from "react";
import { geist } from "@/lib/design/font";
import { Providers } from "./providers";
import "./globals.css";

/** Root layout of the PORTAL build target only (svc-portal). Never indexed (FR-AGY-01q). */
export const metadata: Metadata = {
  title: { default: "Shared report", template: "%s" },
  robots: { index: false, follow: false },
};

export default function PortalRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
