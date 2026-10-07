import localFont from "next/font/local";

/** Geist, self-hosted (the portal CSP forbids third-party font origins — ui-ux §6). */
export const geist = localFont({
  src: "../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  variable: "--font-geist",
  weight: "100 900",
  display: "swap",
});
