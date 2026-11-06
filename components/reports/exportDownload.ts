import { ApiError } from "@/lib/api/errors";

/** 503 `degraded` on POST /reports/export: the file could not be stored. No PDF unit was charged. */
export const EXPORT_NOT_SAVED = "The report couldn't be saved. Try again.";

/** The toast body for a failed export or download. */
export function exportFailureBody(e: Error): string {
  return e instanceof ApiError && e.problem.code === "degraded" ? EXPORT_NOT_SAVED : e.message;
}

/**
 * `download_url` is an http(s) API route that answers a redirect to a short-lived presign. Open it by
 * navigation so the session cookie travels with it; never decode it, never fetch it into a Blob.
 */
export function openDownload(url: string, assign: (url: string) => void = (u) => window.location.assign(u)): void {
  if (!/^https?:\/\//i.test(url)) throw new Error("The download link is not an http(s) address.");
  assign(url);
}
