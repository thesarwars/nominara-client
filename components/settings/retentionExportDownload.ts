/**
 * STORY-185: opens the retention export through the APP's own route (app/api/retention-export/[id]/download), which calls the API
 * server-side with the user's session and answers 302 to the 15-minute presign. By navigation, so the cookie travels; never fetched into a Blob.
 */
export function openRetentionExportDownload(exportId: string, assign: (url: string) => void = (u) => window.location.assign(u)): void {
  if (!/^[A-Za-z0-9_-]+$/.test(exportId)) throw new Error("The export id is not valid.");
  assign(`/api/retention-export/${exportId}/download`);
}
