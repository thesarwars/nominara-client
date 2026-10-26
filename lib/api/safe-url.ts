/**
 * Whether a URL taken from a response may be opened in a tab (STORY-181: the raw route's 302 Location).
 * https always; http only to localhost and never in production; data: only for the demo backend, which
 * has no object store. javascript:, relative, protocol-relative and every other scheme are refused.
 */
export function isSafeRawUrl(location: string, demo: boolean): boolean {
  let u: URL;
  try {
    u = new URL(location);
  } catch {
    return false;
  }
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return process.env.NODE_ENV !== "production" && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]");
  if (u.protocol === "data:") return demo;
  return false;
}
