import type { Metadata } from "next";
import type { ReactNode } from "react";
import { geist } from "@/lib/design/font";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Nominara", template: "%s · Nominara" },
  description: "AI visibility tracking across six answer engines.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      {/* Extensions such as Grammarly inject attributes onto <body> before hydration. */}
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
