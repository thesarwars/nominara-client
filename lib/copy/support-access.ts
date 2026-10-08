import type { AccessGrant } from "@/lib/api/contract";

/** Words for a support grant, shared by the top-bar banner and the trust panel so they cannot disagree. */
export const GRANT_SCOPE_LABEL: Record<AccessGrant["scope"], string> = { metadata: "metadata only", findings: "findings", full: "full access" };
export const grantAccessLabel = (g: Pick<AccessGrant, "allow_write">): string => (g.allow_write ? "can make changes" : "read-only");
