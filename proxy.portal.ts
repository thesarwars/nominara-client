import { NextResponse, type NextRequest } from "next/server";

/**
 * Portal build only: every page is private and never indexed (FR-AGY-01q), and carries its own Content-Security-Policy
 * (STORY-099 · decision 71(a)). Everything is same-origin — the portal CSP forbids third-party origins, so fonts are
 * self-hosted and nothing is fetched from a platform host — with ONE addition: `img-src data:`, because the agency's logo is
 * served inside the themed response as an enveloped `data:` URL (256 KB cap, decision 72).
 *
 * Scripts need a per-request nonce (Next applies it to its own scripts during dynamic rendering). Inline style ATTRIBUTES are
 * allowed because the theme is applied as CSS custom properties on the frame; style ELEMENTS still need the nonce, so an
 * agency stylesheet cannot arrive as markup. The API-sanitised `custom_css` is applied through a constructable stylesheet (CSSOM, which
 * `style-src` does not govern), scoped to one frame (components/portal/ThemeStyle.tsx); the editor preview applies only that saved value.
 */
export default function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  res.headers.set("x-robots-tag", "noindex, nofollow");
  res.headers.set("cache-control", "private, no-store");
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
