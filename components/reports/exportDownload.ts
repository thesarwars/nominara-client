import { ApiError } from "@/lib/api/errors";

/** 503 `degraded` on POST /reports/export: the file could not be stored. No PDF unit was charged. */
export const EXPORT_NOT_SAVED = "The report couldn't be saved. Try again.";

/** The toast body for a failed export or download. */
export function exportFailureBody(e: Error): string {
  return e instanceof ApiError && e.problem.code === "degraded" ? EXPORT_NOT_SAVED : e.message;
}

/**
 * Opens the export through the APP's own route, which calls the API server-side with the user's session and answers
 * 302 to the short-lived presign. The raw `download_url` is the API's host, which the browser holds no cookie for.
 * By navigation, so the cookie travels; never fetched into a Blob, never decoded.
 */
export function openDownload(exportId: string, assign: (url: string) => void = (u) => window.location.assign(u)): void {
  if (!/^[A-Za-z0-9_-]+$/.test(exportId)) throw new Error("The export id is not valid.");
  assign(`/api/exports/${exportId}/download`);
}
